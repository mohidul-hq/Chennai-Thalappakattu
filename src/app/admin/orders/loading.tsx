export default function OrdersLoading() {
  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      {/* Top Header & Live Status Indicators */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-border">
        <div className="space-y-1">
          <div className="h-7 w-44 rounded-lg skeleton-shimmer" />
          <div className="h-3.5 w-60 rounded-md skeleton-shimmer" />
        </div>
        <div className="flex items-center gap-2.5">
          <div className="h-10 w-24 rounded-xl skeleton-shimmer" />
          <div className="h-10 w-32 rounded-xl skeleton-shimmer" />
        </div>
      </div>

      {/* Status Filter Tab Pills Shimmer */}
      <div className="flex items-center gap-2 overflow-hidden py-1">
        {[1, 2, 3, 4, 5, 6].map((tab) => (
          <div
            key={tab}
            className="h-9 w-24 rounded-xl skeleton-shimmer shrink-0"
          />
        ))}
      </div>

      {/* Orders Cards Grid Shimmer */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
        {[1, 2, 3, 4, 5, 6].map((i) => (
          <div
            key={i}
            className="p-4 rounded-2xl border border-border bg-card space-y-3.5 shadow-xs"
          >
            {/* Order Card Header */}
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div className="flex items-center gap-2">
                <div className="w-10 h-10 rounded-xl skeleton-shimmer" />
                <div className="space-y-1">
                  <div className="h-4 w-20 rounded-md skeleton-shimmer" />
                  <div className="h-3 w-16 rounded-md skeleton-shimmer" />
                </div>
              </div>
              <div className="h-6 w-20 rounded-full skeleton-shimmer" />
            </div>

            {/* Food Items in this Order */}
            <div className="space-y-2 py-1">
              {[1, 2, 3].map((row) => (
                <div key={row} className="flex justify-between items-center text-xs">
                  <div className="h-3.5 w-3/4 rounded-md skeleton-shimmer" />
                  <div className="h-3.5 w-10 rounded-md skeleton-shimmer" />
                </div>
              ))}
            </div>

            {/* Total & Action Buttons */}
            <div className="pt-2 border-t border-border flex items-center justify-between gap-2">
              <div className="space-y-1">
                <div className="h-3 w-12 rounded-md skeleton-shimmer" />
                <div className="h-5 w-16 rounded-md skeleton-shimmer" />
              </div>
              <div className="flex items-center gap-2">
                <div className="h-9 w-20 rounded-xl skeleton-shimmer" />
                <div className="h-9 w-24 rounded-xl skeleton-shimmer" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
