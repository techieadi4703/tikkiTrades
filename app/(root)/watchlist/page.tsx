import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { getWatchlistWithQuotes } from "@/lib/server/watchlist";
import WatchlistClient from "./watchlist-client";

export default async function WatchlistPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");
  return <WatchlistClient initialData={await getWatchlistWithQuotes(user.id)} />;
}
