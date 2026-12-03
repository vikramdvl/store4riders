/**
 * Root App Router loading fallback so route transitions without a dedicated
 * segment loading.tsx never show a blank white flash.
 */
export default function RootLoading() {
  return (
    <div className="w-full min-h-screen bg-white">
      <div className="h-10 bg-neutral-50 animate-pulse border-b border-neutral-100" />
      <div className="h-14 bg-white border-b border-neutral-200" />

      <div className="max-w-[1400px] mx-auto px-4 md:px-6 pt-6 pb-20 space-y-6 animate-pulse">
        <div className="h-7 w-56 bg-neutral-200 rounded" />
        <div className="h-44 sm:h-64 w-full bg-neutral-100 rounded-2xl" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6">
          {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
            <div key={i} className="flex flex-col gap-2.5">
              <div className="aspect-[3/4] bg-neutral-100 rounded-lg" />
              <div className="h-3 w-16 bg-neutral-100 rounded" />
              <div className="h-4 w-4/5 bg-neutral-100 rounded" />
              <div className="h-4 w-24 bg-neutral-200 rounded" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
