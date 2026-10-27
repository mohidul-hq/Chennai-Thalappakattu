export default function MenuLoading() {
  return (
    <div className="w-full bg-[#f9fafb] dark:bg-[#09090b] text-foreground min-h-screen font-sans selection:bg-[#FF5722]/20">
      <div className="max-w-[480px] mx-auto min-h-screen flex flex-col pb-24 shadow-2xl relative bg-white dark:bg-[#0c0c0e]">
        {/* Top Header Skeleton */}
        <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#0c0c0e]/95 backdrop-blur-md border-b border-border/80 px-4 py-2.5 flex items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full skeleton-shimmer shrink-0" />
            <div className="space-y-1">
              <div className="h-4 w-28 rounded-md skeleton-shimmer" />
              <div className="h-2.5 w-16 rounded-md skeleton-shimmer" />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="h-8 w-16 rounded-full skeleton-shimmer" />
            <div className="h-8 w-14 rounded-full skeleton-shimmer" />
          </div>
        </header>

        {/* Sticky Search & Dietary Filter Skeleton */}
        <div className="sticky top-[58px] z-30 bg-[#f9fafb]/95 dark:bg-[#09090b]/95 backdrop-blur-md border-b border-border/80 px-4 pt-3 pb-2.5 space-y-2.5">
          {/* Search bar shimmer */}
          <div className="h-10 w-full rounded-full skeleton-shimmer" />

          {/* Veg / Non-Veg filter pills */}
          <div className="flex items-center gap-2 overflow-hidden py-0.5">
            <div className="h-7 w-20 rounded-full skeleton-shimmer shrink-0" />
            <div className="h-7 w-24 rounded-full skeleton-shimmer shrink-0" />
            <div className="h-7 w-16 rounded-full skeleton-shimmer shrink-0" />
            <div className="h-7 w-20 rounded-full skeleton-shimmer shrink-0" />
          </div>
        </div>

        {/* Horizontal Category Nav Shimmer */}
        <div className="bg-white dark:bg-[#101012] border-b border-border/80 px-4 py-2 flex items-center gap-2 overflow-hidden">
          <div className="h-8 w-24 rounded-xl skeleton-shimmer shrink-0" />
          <div className="h-8 w-32 rounded-xl skeleton-shimmer shrink-0" />
          <div className="h-8 w-28 rounded-xl skeleton-shimmer shrink-0" />
          <div className="h-8 w-24 rounded-xl skeleton-shimmer shrink-0" />
        </div>

        {/* Featured / Today's Specials Banner Shimmer */}
        <div className="mx-4 mt-3 p-3.5 rounded-2xl border border-border/60 bg-muted/30 flex items-center justify-between gap-3">
          <div className="space-y-1.5 flex-1">
            <div className="h-4 w-36 rounded-md skeleton-shimmer" />
            <div className="h-3 w-48 rounded-md skeleton-shimmer" />
          </div>
          <div className="w-12 h-12 rounded-xl skeleton-shimmer shrink-0" />
        </div>

        {/* Dish Items Skeleton List */}
        <div className="px-4 py-3 space-y-3">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div
              key={i}
              className="p-3.5 rounded-2xl bg-white dark:bg-[#141416] border border-border/70 flex items-center justify-between gap-3 shadow-2xs"
            >
              {/* Left details */}
              <div className="flex-1 space-y-2 min-w-0">
                <div className="flex items-center gap-1.5">
                  <div className="w-3.5 h-3.5 rounded-xs skeleton-shimmer shrink-0" />
                  <div className="h-4 w-3/4 rounded-md skeleton-shimmer" />
                </div>
                <div className="h-3.5 w-16 rounded-md skeleton-shimmer" />
                <div className="h-2.5 w-5/6 rounded-md skeleton-shimmer" />
              </div>

              {/* Right image + Add button */}
              <div className="relative shrink-0 w-[104px] h-[94px] rounded-2xl skeleton-shimmer overflow-hidden">
                <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-16 h-6 rounded-lg bg-white/80 dark:bg-black/60 backdrop-blur-xs" />
              </div>
            </div>
          ))}
        </div>

        {/* Floating Cart Pill Shimmer at bottom */}
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-[440px] z-40">
          <div className="h-14 w-full rounded-2xl skeleton-shimmer shadow-lg border border-border/60" />
        </div>
      </div>
    </div>
  );
}
