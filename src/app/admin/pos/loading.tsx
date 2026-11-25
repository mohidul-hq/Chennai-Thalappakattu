export default function POSLoading() {
  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col lg:flex-row overflow-hidden bg-background text-foreground">
      {/* Left: Table selector + Menu grid (65% width) */}
      <div className="flex-1 flex flex-col border-r border-border min-w-0 overflow-hidden">
        {/* Top Controls: Search + Table Pills */}
        <div className="p-3.5 border-b border-border bg-card space-y-3">
          <div className="flex items-center gap-3">
            <div className="h-10 flex-1 rounded-xl skeleton-shimmer" />
            <div className="h-10 w-28 rounded-xl skeleton-shimmer shrink-0" />
            <div className="h-10 w-24 rounded-xl skeleton-shimmer shrink-0" />
          </div>

          {/* Table selection row shimmer */}
          <div className="flex items-center gap-2 overflow-hidden py-0.5">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((t) => (
              <div
                key={t}
                className="h-9 w-16 rounded-xl skeleton-shimmer shrink-0"
              />
            ))}
          </div>

          {/* Category Tabs row shimmer */}
          <div className="flex items-center gap-2 overflow-hidden pt-1">
            {[1, 2, 3, 4, 5, 6].map((c) => (
              <div
                key={c}
                className="h-8 w-24 rounded-lg skeleton-shimmer shrink-0"
              />
            ))}
          </div>
        </div>

        {/* Dishes Grid Shimmer */}
        <div className="flex-1 p-3.5 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((i) => (
            <div
              key={i}
              className="p-3 rounded-2xl border border-border bg-card flex flex-col justify-between space-y-2.5 shadow-2xs"
            >
              <div className="w-full h-24 rounded-xl skeleton-shimmer" />
              <div className="space-y-1">
                <div className="h-4 w-4/5 rounded-md skeleton-shimmer" />
                <div className="h-3 w-1/2 rounded-md skeleton-shimmer" />
              </div>
              <div className="flex items-center justify-between pt-1">
                <div className="h-4 w-12 rounded-md skeleton-shimmer" />
                <div className="h-7 w-16 rounded-lg skeleton-shimmer" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Right: Cart / Ticket panel (35% width, min 380px) */}
      <div className="w-full lg:w-[420px] xl:w-[460px] flex flex-col bg-card border-t lg:border-t-0 shadow-lg shrink-0">
        {/* Ticket Header Shimmer */}
        <div className="p-4 border-b border-border flex items-center justify-between bg-muted/20">
          <div className="space-y-1">
            <div className="h-5 w-32 rounded-md skeleton-shimmer" />
            <div className="h-3 w-20 rounded-md skeleton-shimmer" />
          </div>
          <div className="h-8 w-24 rounded-xl skeleton-shimmer" />
        </div>

        {/* Ticket Items List Shimmer */}
        <div className="flex-1 p-4 space-y-3 overflow-y-auto">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className="p-3 rounded-xl border border-border/70 bg-muted/10 flex items-center justify-between gap-3"
            >
              <div className="space-y-1 flex-1">
                <div className="h-4 w-3/4 rounded-md skeleton-shimmer" />
                <div className="h-3 w-16 rounded-md skeleton-shimmer" />
              </div>
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg skeleton-shimmer" />
                <div className="h-4 w-6 rounded-md skeleton-shimmer" />
                <div className="w-7 h-7 rounded-lg skeleton-shimmer" />
                <div className="h-4 w-12 rounded-md skeleton-shimmer ml-1" />
              </div>
            </div>
          ))}
        </div>

        {/* Calculation & Bill Settlement Footer Shimmer */}
        <div className="p-4 border-t border-border bg-muted/20 space-y-3">
          <div className="space-y-1.5 text-xs">
            <div className="flex justify-between">
              <div className="h-3.5 w-16 rounded-md skeleton-shimmer" />
              <div className="h-3.5 w-14 rounded-md skeleton-shimmer" />
            </div>
            <div className="flex justify-between">
              <div className="h-3.5 w-20 rounded-md skeleton-shimmer" />
              <div className="h-3.5 w-12 rounded-md skeleton-shimmer" />
            </div>
            <div className="flex justify-between font-bold pt-1 border-t border-border">
              <div className="h-5 w-24 rounded-md skeleton-shimmer" />
              <div className="h-6 w-20 rounded-md skeleton-shimmer" />
            </div>
          </div>

          {/* Payment Mode Selector Buttons */}
          <div className="grid grid-cols-3 gap-2">
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
            <div className="h-10 rounded-xl skeleton-shimmer" />
          </div>

          {/* Big Print / Settle Action Button */}
          <div className="h-14 w-full rounded-2xl skeleton-shimmer shadow-md" />
        </div>
      </div>
    </div>
  );
}
