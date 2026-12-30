import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getCompanyProfile } from "@/lib/server/market-data";
import { isInWatchlist } from "@/lib/server/watchlist";
import { symbolSchema } from "@/lib/validations";
import StockDetailsClient from "@/components/stocks/StockDetailsClient";
import CompanyNewsFeed from "@/components/stocks/CompanyNewsFeed";
import NewsSkeleton from "@/components/stocks/NewsSkeleton";

export interface StockDetailsPageProps {
  params: Promise<{ symbol: string }>;
}

export default async function StockDetails({ params }: StockDetailsPageProps) {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  const parsed = symbolSchema.safeParse(decodeURIComponent((await params).symbol));
  if (!parsed.success) notFound();
  const symbol = parsed.data;
  const upper = symbol;
  const [alreadyInWatchlist, profile] = await Promise.all([
    isInWatchlist(user.id, symbol),
    getCompanyProfile(symbol).catch(() => null),
  ]);
  const companyName = profile?.name || upper;

  return (
    <StockDetailsClient 
      symbol={symbol}
      upper={upper}
      companyName={companyName}
      alreadyInWatchlist={alreadyInWatchlist}
      newsFeedNode={
        <Suspense fallback={<NewsSkeleton />}>
          <CompanyNewsFeed symbol={symbol} />
        </Suspense>
      }
    />
  );
}