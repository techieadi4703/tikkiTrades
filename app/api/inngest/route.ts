import {serve} from "inngest/next";
import {inngest} from "@/lib/inngest/client";
import { sendDailyNewsSummary, sendSignUpEmail, checkPriceAlerts, purgeGuests } from "@/lib/inngest/functions";

export const { GET, POST, PUT } = serve({
    client: inngest,
    functions: [sendSignUpEmail, sendDailyNewsSummary, checkPriceAlerts, purgeGuests],
})