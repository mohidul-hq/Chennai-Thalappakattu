export default function AdminLoading() {
  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-6">
      {/* Top Welcome & Shift Banner Shimmer */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border">
        <div className="space-y-1.5">
          <div className="h-7 w-48 rounded-lg skeleton-shimmer" />
          <div className="h-4 w-72 rounded-md skeleton-shimmer" />
        </div>
        <div className="flex items-center gap-2.5">
          <div className="h-10 w-28 rounded-xl skeleton-shimmer" />
          <div className="h-10 w-32 rounded-xl skeleton-shimmer" />
        </div>
      </div>

      {/* 4 Stat Cards Shimmer */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((i) => (
          <div
            key={i}
            className="p-4 rounded-2xl border border-border bg-card space-y-3 shadow-xs"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-24 rounded-md skeleton-shimmer" />
              <div className="w-8 h-8 rounded-xl skeleton-shimmer" />
            </div>
            <div className="h-7 w-28 rounded-lg skeleton-shimmer" />
            <div className="h-3 w-36 rounded-md skeleton-shimmer" />
          </div>
        ))}
      </div>

      {/* Main Content Split: Recent Orders & Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Orders List Shimmer (2 cols) */}
        <div className="lg:col-span-2 p-5 rounded-2xl border border-border bg-card space-y-4 shadow-xs">
          <div className="flex items-center justify-between">
            <div className="h-5 w-36 rounded-md skeleton-shimmer" />
            <div className="h-4 w-20 rounded-md skeleton-shimmer" />
          </div>

          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((o) => (
              <div
                key={o}
                className="p-3.5 rounded-xl border border-border/70 bg-muted/20 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl skeleton-shimmer shrink-0" />
                  <div className="space-y-1">
                    <div className="h-4 w-32 rounded-md skeleton-shimmer" />
                    <div className="h-3 w-24 rounded-md skeleton-shimmer" />
                  </div>
                </div>
                <div className="space-y-1 text-right">
                  <div className="h-4 w-16 rounded-md skeleton-shimmer ml-auto" />
                  <div className="h-5 w-20 rounded-full skeleton-shimmer" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Quick Tools & Shortcuts Shimmer (1 col) */}
        <div className="p-5 rounded-2xl border border-border bg-card space-y-4 shadow-xs">
          <div className="h-5 w-32 rounded-md skeleton-shimmer" />
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map((t) => (
              <div
                key={t}
                className="h-14 rounded-xl border border-border/70 bg-muted/20 p-3 flex items-center gap-3"
              >
                <div className="w-8 h-8 rounded-lg skeleton-shimmer shrink-0" />
                <div className="space-y-1 flex-1">
                  <div className="h-3.5 w-28 rounded-md skeleton-shimmer" />
                  <div className="h-2.5 w-20 rounded-md skeleton-shimmer" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
