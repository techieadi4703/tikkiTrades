import { inngest } from '@/lib/inngest/client';
import { NEWS_SUMMARY_EMAIL_PROMPT, PERSONALIZED_WELCOME_EMAIL_PROMPT } from '@/lib/inngest/prompts';
import { sendNewsSummaryEmail, sendPriceAlertEmail, sendWelcomeEmail } from '@/lib/nodemailer';
import { shouldTriggerAlert } from '@/lib/portfolio-math';
import { fireAlert, getActiveAlerts } from '@/lib/server/alerts';
import { getNews, getQuote } from '@/lib/server/market-data';
import { getMailableUsers, getNewsletterRecipients, purgeOldGuests } from '@/lib/server/users';
import { getFormattedTodayDate } from '@/lib/utils';

export const sendSignUpEmail = inngest.createFunction(
    { id: 'sign-up-email', triggers: [{ event: 'app/user.created' }] },
    async ({ event, step }) => {
        const prompt = PERSONALIZED_WELCOME_EMAIL_PROMPT;

        const response = await step.ai.infer('generate-welcome-intro', {
            model: step.ai.models.gemini({ model: 'gemini-2.5-flash-lite' }),
            body: {
                contents: [
                    {
                        role: 'user',
                        parts: [
                            { text: prompt }
                        ]
                    }]
            }
        })

        await step.run('send-welcome-email', async () => {
            const part = response.candidates?.[0]?.content?.parts?.[0];
            const introText = (part && 'text' in part ? part.text : null) ||'Thanks for joining Tikki Trades. You now have the tools to track markets and make smarter moves.'

            const { data: { email, name } } = event;

            return await sendWelcomeEmail({ email, name, intro: introText });
        })

        return {
            success: true,
            message: 'Welcome email sent successfully'
        }
    }
)

export const sendDailyNewsSummary = inngest.createFunction(
    { id: 'daily-news-summary', triggers: [{ event: 'app/send.daily.news' }, { cron: '0 12 * * *' }] },
    async ({ step }) => {
        const users = await step.run('get-recipients', getNewsletterRecipients);

        // Each user gets their own steps, so one failure never re-sends everyone else's email.
        for (const user of users) {
            const articles = await step.run(`fetch-news-${user.id}`, () => getNews(user.symbols).catch(() => []));
            if (articles.length === 0) continue;
            try {
                const response = await step.ai.infer(`summarize-news-${user.id}`, {
                    model: step.ai.models.gemini({ model: 'gemini-2.5-flash-lite' }),
                    body: { contents: [{ role: 'user', parts: [{ text: NEWS_SUMMARY_EMAIL_PROMPT.replace('{{newsData}}', () => JSON.stringify(articles, null, 2)) }] }] },
                });
                const part = response.candidates?.[0]?.content?.parts?.[0];
                const newsContent = part && 'text' in part ? part.text : null;
                if (newsContent) {
                    await step.run(`send-news-${user.id}`, () =>
                        sendNewsSummaryEmail({ email: user.email, date: getFormattedTodayDate(), newsContent }));
                }
            } catch (e) {
                console.error(`Daily news failed for user ${user.id}:`, (e as Error).message);
            }
            // Gemini's free tier limits requests per minute.
            await step.sleep(`rate-limit-${user.id}`, '5s');
        }
        return { users: users.length };
    }
);

export const checkPriceAlerts = inngest.createFunction(
    { id: 'check-price-alerts', concurrency: 1, triggers: [{ event: 'app/check.price.alerts' }, { cron: '*/15 * * * *' }] },
    async ({ step }) => {
        const active = await step.run('get-active-alerts', getActiveAlerts);
        const tickers = [...new Set(active.map((a) => a.ticker))];
        const prices = await step.run('fetch-prices', async () => {
            const map: Record<string, number> = {};
            for (const ticker of tickers) {
                const quote = await getQuote(ticker).catch(() => null);
                if (quote) map[ticker] = quote.c;
            }
            return map;
        });

        const due = active.filter((a) => prices[a.ticker] && shouldTriggerAlert(a.condition, prices[a.ticker], a.targetPrice));
        const users = await step.run('fetch-users', () => getMailableUsers([...new Set(due.map((a) => a.userId))]));
        const emails = new Map(users.map((u) => [u.id, u.email]));

        for (const alert of due) {
            const currentPrice = prices[alert.ticker];
            const direction = alert.condition === 'above' ? 'exceeded' : 'dropped below';
            const message = `Price Alert: ${alert.ticker} has ${direction} your target of $${alert.targetPrice} (Current: $${currentPrice})`;

            const notification = await step.run(`fire-${alert.id}`, async () => {
                const created = await fireAlert(alert.id, message);
                if (created) globalThis.io?.to(`user:${alert.userId}`).emit('alert:triggered', created);
                return created;
            });
            const email = emails.get(alert.userId);
            if (notification && email) {
                await step.run(`email-${alert.id}`, () => sendPriceAlertEmail({
                    email, symbol: alert.ticker, company: alert.ticker, currentPrice,
                    targetPrice: alert.targetPrice, condition: alert.condition, timestamp: new Date().toUTCString(),
                }));
            }
        }
        return { checked: active.length, triggered: due.length };
    }
);

export const purgeGuests = inngest.createFunction(
    { id: 'purge-guests', triggers: [{ cron: '0 3 * * *' }] },
    async ({ step }) => ({ removed: await step.run('purge', () => purgeOldGuests()) }),
);
