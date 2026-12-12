import { Client } from '@elastic/elasticsearch';
import { env } from './env';

export const esClient = new Client({
  node: env.ELASTICSEARCH_URL,
  requestTimeout: 10000,
});

export const EMAIL_INDEX = env.ELASTICSEARCH_INDEX;

export async function initializeElasticsearchIndex(): Promise<void> {
  try {
    const health = await esClient.cluster.health();
    console.log(`✅ Elasticsearch connected (status: ${health.status})`);

    const exists = await esClient.indices.exists({ index: EMAIL_INDEX });
    if (!exists) {
      await esClient.indices.create({
        index: EMAIL_INDEX,
        mappings: {
          properties: {
            emailJobId: { type: 'keyword' },
            userId: { type: 'keyword' },
            senderId: { type: 'keyword' },
            senderEmail: { type: 'keyword' },
            senderName: { type: 'text', fields: { keyword: { type: 'keyword' } } },
            recipientEmail: {
              type: 'text',
              fields: { keyword: { type: 'keyword' } },
            },
            subject: {
              type: 'text',
              fields: { keyword: { type: 'keyword' } },
            },
            body: { type: 'text' },
            status: { type: 'keyword' },
            scheduledAt: { type: 'date' },
            sentAt: { type: 'date' },
            previewUrl: { type: 'keyword', index: false },
            errorMessage: { type: 'text' },
            createdAt: { type: 'date' },
            updatedAt: { type: 'date' },
          },
        },
      });
      console.log(`✅ Created Elasticsearch index "${EMAIL_INDEX}"`);
    } else {
      console.log(`✅ Elasticsearch index "${EMAIL_INDEX}" already exists`);
    }
  } catch (err) {
    console.error(
      '⚠️ Elasticsearch initialization warning (search will degrade gracefully until ES is ready):',
      err instanceof Error ? err.message : err
    );
  }
}
