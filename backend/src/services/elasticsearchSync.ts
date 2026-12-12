import { esClient, EMAIL_INDEX } from '../config/elasticsearch';
import { EmailJob, EmailJobStatus, IEmailJob } from '../models/EmailJob';

interface EmailSearchDocument {
  emailJobId: string;
  userId: string;
  senderId: string;
  senderName: string;
  senderEmail: string;
  recipientEmail: string;
  subject: string;
  body: string;
  status: EmailJobStatus;
  scheduledAt: string;
  sentAt?: string;
  previewUrl?: string;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

function toEsDocument(job: IEmailJob): EmailSearchDocument {
  return {
    emailJobId: job._id.toString(),
    userId: job.userId.toString(),
    senderId: job.senderId.toString(),
    senderName: job.senderName,
    senderEmail: job.senderEmail,
    recipientEmail: job.recipientEmail,
    subject: job.subject,
    body: job.body,
    status: job.status,
    scheduledAt: job.scheduledAt.toISOString(),
    sentAt: job.sentAt ? job.sentAt.toISOString() : undefined,
    previewUrl: job.previewUrl,
    errorMessage: job.errorMessage,
    createdAt: job.createdAt.toISOString(),
    updatedAt: job.updatedAt.toISOString(),
  };
}

export async function indexEmailJob(job: IEmailJob): Promise<void> {
  try {
    await esClient.index({
      index: EMAIL_INDEX,
      id: job._id.toString(),
      document: toEsDocument(job),
      refresh: 'wait_for',
    });
  } catch (err) {
    console.error(
      `⚠️ Failed to index EmailJob ${job._id.toString()} in Elasticsearch:`,
      err instanceof Error ? err.message : err
    );
  }
}

export async function bulkIndexEmailJobs(jobs: IEmailJob[]): Promise<void> {
  if (jobs.length === 0) return;

  try {
    const operations = jobs.flatMap((job) => [
      { index: { _index: EMAIL_INDEX, _id: job._id.toString() } },
      toEsDocument(job),
    ]);

    await esClient.bulk({ operations, refresh: true });
  } catch (err) {
    console.error(
      '⚠️ Failed to bulk-index EmailJobs in Elasticsearch:',
      err instanceof Error ? err.message : err
    );
  }
}

export interface SearchEmailsParams {
  userId: string;
  query: string;
  status?: EmailJobStatus | 'all';
  page: number;
  limit: number;
}

export interface SearchEmailsResponse {
  items: IEmailJob[];
  total: number;
  page: number;
  limit: number;
  engine: 'elasticsearch' | 'mongodb-fallback';
}

export async function searchEmails(params: SearchEmailsParams): Promise<SearchEmailsResponse> {
  const from = (params.page - 1) * params.limit;
  const trimmedQuery = params.query.trim();

  try {
    const filterClauses: Array<Record<string, unknown>> = [
      { term: { userId: params.userId } },
    ];

    if (params.status && params.status !== 'all') {
      filterClauses.push({ term: { status: params.status } });
    }

    const mustClauses: Array<Record<string, unknown>> = trimmedQuery
      ? [
          {
            bool: {
              should: [
                {
                  multi_match: {
                    query: trimmedQuery,
                    fields: ['subject^3', 'recipientEmail^3', 'body', 'senderEmail^2', 'senderName'],
                    type: 'best_fields',
                    fuzziness: 'AUTO',
                  },
                },
                {
                  multi_match: {
                    query: trimmedQuery,
                    fields: ['subject^3', 'recipientEmail^3', 'senderEmail^2', 'body'],
                    type: 'phrase_prefix',
                  },
                },
              ],
              minimum_should_match: 1,
            },
          },
        ]
      : [{ match_all: {} }];

    const esResponse = await esClient.search<EmailSearchDocument>({
      index: EMAIL_INDEX,
      from,
      size: params.limit,
      query: {
        bool: {
          must: mustClauses,
          filter: filterClauses,
        },
      },
      sort: [{ scheduledAt: { order: 'desc' } }],
    });

    const totalRaw = esResponse.hits.total;
    const total = typeof totalRaw === 'number' ? totalRaw : totalRaw?.value ?? 0;

    const hitIds = esResponse.hits.hits
      .map((hit) => hit._source?.emailJobId ?? hit._id)
      .filter((id): id is string => Boolean(id));

    if (hitIds.length === 0) {
      return {
        items: [],
        total,
        page: params.page,
        limit: params.limit,
        engine: 'elasticsearch',
      };
    }

    const docs = await EmailJob.find({ _id: { $in: hitIds }, userId: params.userId });
    const docMap = new Map(docs.map((doc) => [doc._id.toString(), doc]));
    const orderedDocs: IEmailJob[] = [];
    for (const id of hitIds) {
      const match = docMap.get(id);
      if (match) {
        orderedDocs.push(match);
      }
    }

    return {
      items: orderedDocs,
      total,
      page: params.page,
      limit: params.limit,
      engine: 'elasticsearch',
    };
  } catch (err) {
    console.warn(
      '⚠️ Elasticsearch query failed, falling back to MongoDB search:',
      err instanceof Error ? err.message : err
    );

    const mongoFilter: Record<string, unknown> = { userId: params.userId };
    if (params.status && params.status !== 'all') {
      mongoFilter.status = params.status;
    }
    if (trimmedQuery) {
      const escaped = trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      mongoFilter.$or = [
        { recipientEmail: regex },
        { subject: regex },
        { body: regex },
        { senderEmail: regex },
      ];
    }

    const [items, total] = await Promise.all([
      EmailJob.find(mongoFilter)
        .sort({ scheduledAt: -1 })
        .skip(from)
        .limit(params.limit),
      EmailJob.countDocuments(mongoFilter),
    ]);

    return {
      items,
      total,
      page: params.page,
      limit: params.limit,
      engine: 'mongodb-fallback',
    };
  }
}
