import { BellRing, MessageSquareText, Wallet } from "lucide-react";

const FEATURES = [
  { icon: Wallet, title: "Paper trading", text: "Practice with $100,000 of simulated cash at current market prices." },
  { icon: MessageSquareText, title: "Portfolio assistant", text: "Ask about your watchlist, holdings and orders. Answers come from your own data." },
  { icon: BellRing, title: "Price alerts", text: "Choose a target price and get an email when a stock crosses it." },
];

// A fixed drawing, not market data.
const LINE = "0,118 25,108 50,112 75,92 100,99 125,80 150,86 175,71 200,78 225,58 250,66 275,49 300,55 325,38 350,44 375,27 400,20";

const AuthVisualPanel = () => (
  <section className="hidden lg:flex flex-col gap-8 pl-8 justify-center">
    <div className="space-y-3">
      <h2 className="text-4xl font-bold text-white leading-tight">
        Track real stocks. <span className="text-emerald-400">Practice without risk.</span>
      </h2>
      <p className="text-gray-400 max-w-md">Watchlists, a portfolio tracker and paper trading in one place.</p>
    </div>

    <div className="bg-black/40 border border-white/10 p-5 rounded-xl">
      <svg viewBox="0 0 400 130" className="w-full h-36" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="authChart" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
          </linearGradient>
        </defs>
        <polygon fill="url(#authChart)" points={`0,130 ${LINE} 400,130`} />
        <polyline fill="none" stroke="#10b981" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" points={LINE} />
      </svg>
      <p className="mt-2 text-xs text-gray-500">Illustration only</p>
    </div>

    <ul className="space-y-4">
      {FEATURES.map(({ icon: Icon, title, text }) => (
        <li key={title} className="flex gap-4">
          <span className="h-10 w-10 shrink-0 rounded-lg bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
            <Icon className="h-5 w-5 text-emerald-500" />
          </span>
          <div>
            <h3 className="font-semibold text-white">{title}</h3>
            <p className="text-sm text-gray-400">{text}</p>
          </div>
        </li>
      ))}
    </ul>
  </section>
);

export default AuthVisualPanel;
