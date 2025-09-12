import { CandlestickChart } from "@/components/candlestick-chart";

export default function Home() {
  return (
    <div className="min-h-screen p-8">
      <div className="max-w-6xl mx-auto">
        <div className="mb-8">
          <h1 className="text-3xl font-bold mb-2">Memecoin Crash Game</h1>
          <p className="text-muted-foreground">
            Live simulation of rugs.fun crash mechanics with real-time candlestick chart
          </p>
        </div>
        
        <div className="bg-card rounded-lg border p-6">
          <CandlestickChart />
        </div>
      </div>
    </div>
  );
}
