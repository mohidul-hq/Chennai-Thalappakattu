export default function HomeLoading() {
  return (
    <div className="w-full bg-[#f9fafb] dark:bg-[#09090b] text-foreground min-h-screen font-sans selection:bg-[#FF5722]/20">
      <main className="max-w-[480px] mx-auto min-h-screen flex flex-col pb-16 bg-white dark:bg-[#0c0c0e] shadow-2xl relative">
        {/* Top Header Shimmer */}
        <header className="p-4 flex items-center justify-between border-b border-border/80">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full skeleton-shimmer" />
            <div className="space-y-1">
              <div className="h-4 w-32 rounded-md skeleton-shimmer" />
              <div className="h-2.5 w-20 rounded-md skeleton-shimmer" />
            </div>
          </div>
          <div className="h-8 w-20 rounded-full skeleton-shimmer" />
        </header>

        {/* Hero Section Banner Shimmer */}
        <div className="p-4 space-y-4">
          <div className="w-full h-48 rounded-3xl skeleton-shimmer relative overflow-hidden">
            <div className="absolute inset-x-4 bottom-4 space-y-2">
              <div className="h-6 w-3/4 rounded-lg bg-white/60 dark:bg-black/50" />
              <div className="h-4 w-1/2 rounded-md bg-white/50 dark:bg-black/40" />
            </div>
          </div>

          {/* Action Buttons Shimmer */}
          <div className="grid grid-cols-2 gap-3">
            <div className="h-12 rounded-2xl skeleton-shimmer" />
            <div className="h-12 rounded-2xl skeleton-shimmer" />
          </div>
        </div>

        {/* Popular Dishes Carousel Shimmer */}
        <div className="px-4 py-2 space-y-3">
          <div className="flex items-center justify-between">
            <div className="h-5 w-32 rounded-md skeleton-shimmer" />
            <div className="h-3.5 w-16 rounded-md skeleton-shimmer" />
          </div>

          <div className="flex gap-3 overflow-hidden pb-2">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="w-40 shrink-0 p-3 rounded-2xl border border-border/70 bg-muted/20 space-y-2.5"
              >
                <div className="w-full h-24 rounded-xl skeleton-shimmer" />
                <div className="h-3.5 w-3/4 rounded-md skeleton-shimmer" />
                <div className="flex items-center justify-between pt-1">
                  <div className="h-3 w-12 rounded-md skeleton-shimmer" />
                  <div className="h-6 w-14 rounded-lg skeleton-shimmer" />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Categories Section Shimmer */}
        <div className="px-4 py-3 space-y-3">
          <div className="h-5 w-36 rounded-md skeleton-shimmer" />
          <div className="grid grid-cols-2 gap-3">
            {[1, 2, 4, 5].map((i) => (
              <div
                key={i}
                className="h-20 rounded-2xl border border-border/70 bg-muted/20 p-3 flex items-center gap-3"
              >
                <div className="w-12 h-12 rounded-xl skeleton-shimmer shrink-0" />
                <div className="space-y-1.5 flex-1">
                  <div className="h-3.5 w-4/5 rounded-md skeleton-shimmer" />
                  <div className="h-2.5 w-1/2 rounded-md skeleton-shimmer" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
