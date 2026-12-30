import { getUserJournalEntries } from "@/lib/actions/journal.actions";
import JournalClient from "./journal-client";
import { JOURNAL_ROLES, requirePageRole } from "@/lib/auth/session";

export const metadata = {
  title: "AI Trade Journal | Tikki Trades",
  description: "Log your trades and get brutally honest AI feedback.",
};

const JournalPage = async () => {
  await requirePageRole(JOURNAL_ROLES);

  const entries = await getUserJournalEntries();

  return <JournalClient initialEntries={entries} />;
};

export default JournalPage;
