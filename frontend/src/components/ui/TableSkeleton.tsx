import React from 'react';

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 6 }) => {
  return (
    <div className="divide-y divide-slate-200">
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="flex items-center gap-4 px-6 py-4 animate-pulse">
          <div className="h-4 w-48 rounded bg-slate-200" />
          <div className="h-4 w-64 rounded bg-slate-200 flex-1" />
          <div className="h-6 w-20 rounded-full bg-slate-200" />
          <div className="h-4 w-32 rounded bg-slate-200" />
          <div className="h-4 w-24 rounded bg-slate-200" />
        </div>
      ))}
    </div>
  );
};
