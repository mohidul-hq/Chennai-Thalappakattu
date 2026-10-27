export default function OrderStatusLoading() {
  return (
    <div className="w-full bg-[#f9fafb] dark:bg-[#09090b] text-foreground min-h-screen font-sans selection:bg-[#FF5722]/20">
      <main className="max-w-[480px] mx-auto min-h-screen flex flex-col p-4 space-y-4 bg-white dark:bg-[#0c0c0e] shadow-2xl">
        {/* Header Shimmer */}
        <div className="flex items-center justify-between py-2 border-b border-border/80">
          <div className="h-6 w-32 rounded-lg skeleton-shimmer" />
          <div className="h-8 w-20 rounded-full skeleton-shimmer" />
        </div>

        {/* Big Status Cooking Card Shimmer */}
        <div className="p-6 rounded-3xl border border-border/70 bg-gradient-to-b from-muted/40 to-muted/10 space-y-4 text-center flex flex-col items-center">
          <div className="w-20 h-20 rounded-full skeleton-shimmer" />
          <div className="h-6 w-48 rounded-lg skeleton-shimmer" />
          <div className="h-3.5 w-64 rounded-md skeleton-shimmer" />

          {/* Progress bar shimmer */}
          <div className="w-full h-3 rounded-full skeleton-shimmer mt-2" />

          {/* 4 Steps Shimmer */}
          <div className="w-full grid grid-cols-4 gap-2 pt-2">
            {[1, 2, 3, 4].map((s) => (
              <div key={s} className="space-y-1 flex flex-col items-center">
                <div className="w-6 h-6 rounded-full skeleton-shimmer" />
                <div className="h-2 w-10 rounded-sm skeleton-shimmer" />
              </div>
            ))}
          </div>
        </div>

        {/* Order Details Card Shimmer */}
        <div className="p-4 rounded-2xl border border-border/70 bg-muted/20 space-y-3">
          <div className="flex items-center justify-between">
            <div className="h-4 w-28 rounded-md skeleton-shimmer" />
            <div className="h-4 w-20 rounded-md skeleton-shimmer" />
          </div>

          <div className="space-y-2 pt-1 border-t border-border/60">
            {[1, 2, 3].map((it) => (
              <div key={it} className="flex items-center justify-between py-1">
                <div className="h-3.5 w-40 rounded-md skeleton-shimmer" />
                <div className="h-3.5 w-14 rounded-md skeleton-shimmer" />
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-border/60 flex items-center justify-between">
            <div className="h-4 w-24 rounded-md skeleton-shimmer" />
            <div className="h-5 w-20 rounded-md skeleton-shimmer" />
          </div>
        </div>
      </main>
    </div>
  );
}
