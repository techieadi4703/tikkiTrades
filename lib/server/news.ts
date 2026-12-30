import 'server-only';

import { GoogleGenAI } from '@google/genai';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { newsCache, type NewsArticle, type SentinelScore } from '@/db/schema';
import { sentinelSchema } from '@/lib/validations';
import { getDateRange, formatArticle } from '@/lib/utils';
import { fetchJSON, getBasicFinancials, getQuote, getYahooNews } from './market-data';
import { usingFixtures } from './market-fixtures';

const SENTIMENTS = ['Positive', 'Negative', 'Neutral'] as const;
const FINNHUB_BASE_URL = 'https://finnhub.io/api/v1';

export async function getCompanyNewsWithSentiment(symbol: string): Promise<{ articles: NewsArticle[], score?: SentinelScore }> {
  if (usingFixtures()) return { articles: [] };
  try {
    const db = getDb();
    const upperSymbol = symbol.toUpperCase();
    const now = new Date();

    const [cached] = await db.select().from(newsCache).where(eq(newsCache.symbol, upperSymbol));
    // Without a score, retry sooner, but not on every page view while Gemini is down.
    const maxAgeMs = (cached?.sentinelScore ? 30 : 5) * 60 * 1000;
    if (cached && now.getTime() - cached.updatedAt.getTime() < maxAgeMs) {
      return { articles: cached.articles, score: cached.sentinelScore ?? undefined };
    }

    const range = getDateRange(7);
    const token = process.env.FINNHUB_API_KEY;
    let articles: any[] = [];
    if (!upperSymbol.includes('.')) {
      try {
        const url = `${FINNHUB_BASE_URL}/company-news?symbol=${encodeURIComponent(upperSymbol)}&from=${range.from}&to=${range.to}&token=${token}`;
        articles = await fetchJSON<any[]>(url, 0); 
      } catch (err) {
        console.warn(`Finnhub news fetch failed for ${upperSymbol}`);
      }
    } else {
      // Use Yahoo Finance specifically for .NS and other international stocks
      articles = await getYahooNews(upperSymbol);
    }
    
    const validArticles = (articles || []).filter(a => a.headline && a.summary && a.url && a.datetime);
    
    // Limit to top 6 articles to preserve Gemini API limits and layout density
    const topArticles = validArticles.slice(0, 6).map((a, idx) => formatArticle(a, true, upperSymbol, idx)) as any[];
    
    let ai: GoogleGenAI | null = null;
    if (process.env.GEMINI_API_KEY) {
      ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    }

    if (ai && topArticles.length > 0) {
      const prompt = `Analyze the sentiment of the following financial news articles.
For each article, reply with exactly one word: "Positive", "Negative", or "Neutral".
Return the results as a valid JSON array of strings in the exact same order as the articles provided.

Articles:
${topArticles.map((a, i) => `[${i}] Headline: "${a.headline}". Summary: "${a.summary}"`).join('\n\n')}`;

      try {
        const response = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: prompt,
          config: { responseMimeType: 'application/json' }
        });
        
        const responseText = response.text || "[]";
        const sentiments: unknown = JSON.parse(responseText);
        topArticles.forEach((article, i) => {
          const label = Array.isArray(sentiments) ? String(sentiments[i]).toLowerCase() : '';
          article.sentiment = SENTIMENTS.find((s) => label.includes(s.toLowerCase()));
        });
      } catch (err) {
        // Headlines are shown without a label rather than with an invented one.
        console.error('News sentiment failed:', (err as Error).message);
      }
    }

    // Generate Sentinel Score
    let sentinelScore: SentinelScore | undefined = undefined;
    
    try {
      if (ai) {
        const [fundamentals, quote] = await Promise.all([
          getBasicFinancials(upperSymbol),
          getQuote(upperSymbol)
        ]);

        const positiveCount = topArticles.filter(a => a.sentiment === 'Positive').length;
        const negativeCount = topArticles.filter(a => a.sentiment === 'Negative').length;
        const neutralCount = topArticles.filter(a => a.sentiment === 'Neutral').length;

        const currentPrice = quote?.c || 0;
        const volume = quote?.v || 0;
        const peRatio = fundamentals?.metric?.peBasicExclExtraTTM || fundamentals?.metric?.peNormalizedAnnual || 'N/A';
        const revGrowth = fundamentals?.metric?.revenueGrowthTTMYoy || fundamentals?.metric?.revenueGrowth3Y || 'N/A';
        const high52 = fundamentals?.metric?.['52WeekHigh'] || quote?.h || 'N/A';
        const low52 = fundamentals?.metric?.['52WeekLow'] || quote?.l || 'N/A';
        const avgVolume = fundamentals?.metric?.['10DayAverageTradingVolume'] || 'N/A';

        const scorePrompt = `You are a professional AI stock analyst. Analyze ${upperSymbol}.
Data:
- Current Price: $${currentPrice}
- 52W High/Low: $${high52} / $${low52}
- P/E Ratio: ${peRatio}
- Revenue Growth: ${revGrowth}%
${positiveCount + negativeCount + neutralCount ? `- News Sentiment: ${positiveCount} Positive, ${negativeCount} Negative, ${neutralCount} Neutral.` : ''}
${volume ? `- Current Volume: ${volume} (Avg: ${avgVolume})` : ''}

Generate a composite "Sentinel Score" rating.
You MUST reply with exactly and ONLY a JSON object evaluating this data. Any text outside JSON will break the parsing. Format:
{
  "score": number (0 to 100, 100 being best),
  "verdict": "Strong Buy" | "Buy" | "Hold" | "Sell" | "Strong Sell",
  "rationale": "A 2-3 sentence explanation of your rating",
  "bulls": ["Reason 1", "Reason 2"],
  "bears": ["Concern 1", "Concern 2"]
}`;

        const scoreResponse = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: scorePrompt,
          config: { responseMimeType: 'application/json' }
        });
        
        const rawText = scoreResponse.text || "{}";
        const cleanJsonText = rawText.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        sentinelScore = sentinelSchema.parse(JSON.parse(cleanJsonText));
      }
    } catch (err) {
      // Show no score rather than an invented one.
      console.warn('Sentinel Score generation failed:', (err as Error).message);
    }

    const row = { articles: topArticles as NewsArticle[], sentinelScore: sentinelScore ?? null, updatedAt: now };
    await db.insert(newsCache).values({ symbol: upperSymbol, ...row })
      .onConflictDoUpdate({ target: newsCache.symbol, set: row });

    return { articles: row.articles, score: sentinelScore };
  } catch (error) {
    console.error('getCompanyNewsWithSentiment error:', error);
    return { articles: [], score: undefined };
  }
}
