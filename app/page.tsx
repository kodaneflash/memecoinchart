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
        
        <div className="mt-6 text-sm text-muted-foreground">
          <p className="mb-2">
            <strong>Game Mechanics:</strong> Price starts at 1.0x and ticks up/down every 60ms
          </p>
          <ul className="list-disc list-inside space-y-1 ml-4">
            <li><strong>Drift:</strong> Small movements (0.05% - 0.2%)</li>
            <li><strong>Big Moves:</strong> 3.5% chance for 2% - 6% jumps</li>
            <li><strong>God Candles:</strong> 0.001% chance for 10x multiplier</li>
            <li><strong>Rug Risk:</strong> 0.12% chance per tick to crash</li>
          </ul>
        </div>
      </div>
    </div>
  );
}
