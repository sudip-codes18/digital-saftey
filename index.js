const express = require("express");
const cors = require("cors");
const dotenv = require("dotenv");
const Groq = require("groq-sdk");

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: "25mb" })); // Needed for base64 image uploads

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

// Helper: Extract all URLs from text
function extractUrls(text = "") {
  const urlRegex = /(https?:\/\/[^\s"'<>]+|www\.[^\s"'<>]+)/gi;
  return text.match(urlRegex) || [];
}

// Helper: Check URLs for common scam / custom-deployed phishing traits
function analyzeLinks(urls) {
  const redFlags = [];
  const suspiciousPatterns = [
    {
      pattern: /bit\.ly|tinyurl\.com|t\.co|shorturl/i,
      msg: "Uses a shortened URL to hide the real destination.",
    },
    {
      pattern: /\.vercel\.app|\.netlify\.app|\.github\.io|\.pages\.dev|\.glitch\.me|\.ngrok/i,
      msg: "Uses a free developer hosting domain (common for fake deployed scam sites).",
    },
    {
      pattern: /\.xyz|\.top|\.buzz|\.click|\.info|\.shop|\.loan/i,
      msg: "Uses a high-risk cheap domain extension.",
    },
    {
      pattern: /https?:\/\/\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/i,
      msg: "Link points directly to an IP address instead of a real company domain.",
    },
  ];

  for (const url of urls) {
    for (const rule of suspiciousPatterns) {
      if (rule.pattern.test(url)) {
        redFlags.push(`Suspicious link (${url}): ${rule.msg}`);
      }
    }
  }
  return redFlags;
}

// Helper: Live web search using Tavily API
async function searchLiveWeb(query) {
  if (!process.env.TAVILY_API_KEY) return [];
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: process.env.TAVILY_API_KEY,
        query,
        max_results: 4,
      }),
    });
    const data = await res.json();
    return (data.results || []).map((r) => ({
      title: r.title,
      url: r.url,
      content: r.content,
    }));
  } catch {
    return [];
  }
}

// Helper: Clean user input into a bare domain name
function normalizeDomain(input = "") {
  let cleaned = input.trim().toLowerCase();
  if (!cleaned) return "";
  try {
    if (!/^https?:\/\//i.test(cleaned)) {
      cleaned = "https://" + cleaned;
    }
    const hostname = new URL(cleaned).hostname;
    return hostname.replace(/^www\./, "");
  } catch {
    return cleaned.replace(/^https?:\/\//i, "").replace(/^www\./, "").split("/")[0];
  }
}

// Helper: Format ISO date string into readable date
function formatDate(isoString) {
  if (!isoString) return null;
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

// Helper: Calculate age string from registration date
function calculateAge(createdIso) {
  const created = new Date(createdIso);
  const now = new Date();
  const diffMs = now - created;
  if (diffMs < 0) return { text: "Unknown", days: 0 };

  const totalDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const years = Math.floor(totalDays / 365);
  const remainingDaysAfterYears = totalDays % 365;
  const months = Math.floor(remainingDaysAfterYears / 30);
  const days = remainingDaysAfterYears % 30;

  const parts = [];
  if (years > 0) parts.push(`${years} yr${years > 1 ? "s" : ""}`);
  if (months > 0) parts.push(`${months} mo${months > 1 ? "s" : ""}`);
  if (years === 0 && days >= 0) parts.push(`${days} day${days !== 1 ? "s" : ""}`);

  return { text: parts.join(", "), days: totalDays };
}

// ROUTE 1: Scam & Claim Verifier
app.post("/api/verify", async (req, res) => {
  try {
    const { message = "", image = null } = req.body;
    let extractedInfo = {
      companyName: "",
      claimedAmount: "",
      extractedLinks: [],
      summaryOfImage: "",
      rawTextFromImage: "",
    };

    // STAGE 1: Break Image into Pieces using Groq Vision (Qwen 3.8 27B)
    if (image && image.data) {
      const visionRes = await groq.chat.completions.create({
        model: "qwen/qwen3.8-27b",
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text: `Carefully break this image into pieces and extract ALL details as strict JSON with these exact keys:
{
  "companyName": "name of company/brand/celebrity mentioned, or empty string",
  "claimedAmount": "any IPO price, rupees, dollars, reward, or money amount mentioned",
  "extractedLinks": ["every URL, website, or domain visible in the image"],
  "rawTextFromImage": "all important text read from the image",
  "summaryOfImage": "1-2 sentence summary of what the image is claiming"
}`,
              },
              {
                type: "image_url",
                image_url: { url: image.data },
              },
            ],
          },
        ],
      });

      try {
        extractedInfo = JSON.parse(visionRes.choices[0].message.content);
      } catch {
        extractedInfo.summaryOfImage = visionRes.choices[0].message.content;
      }
    }

    // STAGE 2: Combine & Audit All Links (Text + Image)
    const allLinks = [
      ...new Set([
        ...extractUrls(message),
        ...extractUrls(extractedInfo.rawTextFromImage || ""),
        ...(extractedInfo.extractedLinks || []),
      ]),
    ];
    const linkRedFlags = analyzeLinks(allLinks);

    // STAGE 3: Live Web Search to Verify Official Company Info
    const searchQuery = [
      extractedInfo.companyName,
      extractedInfo.claimedAmount,
      message.slice(0, 120),
      "official news IPO",
    ]
      .filter(Boolean)
      .join(" ")
      .trim();

    const searchResults = await searchLiveWeb(searchQuery);

    // STAGE 4: Final Verdict Engine (OpenAI GPT-OSS 120B)
    const verdictRes = await groq.chat.completions.create({
      model: "openai/gpt-oss-120b",
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `You are a strict cybersecurity & scam verification expert.
Analyze the user's message, the extracted image pieces, the link forensic flags, and the live web search results.
CRITICAL RULES:
1. If the link in the post is a free hosting site (like vercel.app, netlify.app) or doesn't match the company's official website from the search results, mark it as SCAM.
2. If the post asks to send money/IPO rupees to a personal account, share OTP, or claims fake giveaways, mark it as SCAM.
3. If the info is FALSE/SCAM/UNVERIFIED, start the explanation with "No, it's wrong!" and clearly explain why.
4. Return ONLY valid JSON with this exact format:
{
  "verdict": "SAFE" or "SCAM",
  "riskScore": number from 0 to 100 (0 = completely safe, 100 = definite scam),
  "explanation": "clear verdict starting with 'No, it's wrong!' if SCAM, or confirming if SAFE",
  "redFlags": ["list every red flag found, including mismatched links, fake amounts, or urgency"],
  "sources": [{"title": "source title", "url": "https://..."}]
}`,
        },
        {
          role: "user",
          content: JSON.stringify({
            userMessage: message,
            extractedImagePieces: extractedInfo,
            detectedLinks: allLinks,
            automaticLinkWarnings: linkRedFlags,
            liveWebSearchResults: searchResults,
          }),
        },
      ],
    });

    const finalVerdict = JSON.parse(verdictRes.choices[0].message.content);

    if (linkRedFlags.length > 0) {
      finalVerdict.redFlags = [
        ...new Set([...(finalVerdict.redFlags || []), ...linkRedFlags]),
      ];
    }
    if (
      (!finalVerdict.sources || finalVerdict.sources.length === 0) &&
      searchResults.length > 0
    ) {
      finalVerdict.sources = searchResults.map((s) => ({
        title: s.title,
        url: s.url,
      }));
    }

    res.json(finalVerdict);
  } catch (err) {
    console.error("Verification error:", err);
    res.status(500).json({ error: err.message || "Internal server error" });
  }
});

// ROUTE 2: Website / Domain Age & Authenticity Checker (Free RDAP API)
app.post("/api/check-domain", async (req, res) => {
  try {
    const rawDomain = req.body?.domain || "";
    const domain = normalizeDomain(rawDomain);

    if (!domain || !domain.includes(".")) {
      return res.status(400).json({
        error: "Please enter a valid domain name (e.g., google.com).",
      });
    }

    let rdapUrl = `https://rdap.org/domain/${encodeURIComponent(domain)}`;
    if (domain.endsWith(".com")) {
      rdapUrl = `https://rdap.verisign.com/com/v1/domain/${encodeURIComponent(domain)}`;
    } else if (domain.endsWith(".net")) {
      rdapUrl = `https://rdap.verisign.com/net/v1/domain/${encodeURIComponent(domain)}`;
    }

    const rdapRes = await fetch(rdapUrl, {
      headers: {
        Accept: "application/rdap+json, application/json",
        "User-Agent": "Mozilla/5.0 (ScamVerifierHackathon)",
      },
      redirect: "follow",
    });

    if (!rdapRes.ok) {
      return res.status(404).json({
        error: `No public RDAP registration record found for "${domain}". Note that some country-code or newer extensions don't publish public RDAP dates.`,
      });
    }

    const data = await rdapRes.json();
    const events = Array.isArray(data.events) ? data.events : [];

    const registrationEvent = events.find((e) => e.eventAction === "registration");
    const expirationEvent = events.find((e) => e.eventAction === "expiration");
    const lastChangedEvent = events.find((e) => e.eventAction === "last changed");

    if (!registrationEvent?.eventDate) {
      return res.json({
        domain,
        trustLevel: "MODERATE",
        ageText: "Unknown",
        createdDate: null,
        expiresDate: formatDate(expirationEvent?.eventDate),
        updatedDate: formatDate(lastChangedEvent?.eventDate),
        summary:
          "The registry responded, but did not provide a public registration date for this domain.",
      });
    }

    const { text: ageText, days: ageDays } = calculateAge(registrationEvent.eventDate);

    let trustLevel = "MODERATE";
    let summary =
      "This domain is moderately aged. Still verify official links before entering sensitive info or money.";

    if (ageDays < 90) {
      trustLevel = "NEW";
      summary =
        "Warning: This domain was registered less than 90 days ago. Be very cautious if it claims to be an established bank, brand, or official IPO portal.";
    } else if (ageDays >= 365 * 3) {
      trustLevel = "ESTABLISHED";
      summary =
        "This domain has been registered for over 3 years, which is a positive trust signal (though you should still watch out for lookalike URLs).";
    }

    res.json({
      domain,
      trustLevel,
      ageText,
      createdDate: formatDate(registrationEvent.eventDate),
      expiresDate: formatDate(expirationEvent?.eventDate),
      updatedDate: formatDate(lastChangedEvent?.eventDate),
      summary,
    });
  } catch (err) {
    console.error("Domain check error:", err);
    res.status(500).json({ error: "Failed to check domain registration data." });
  }
});

// ROUTE 3: Translate Verification Result (English -> Nepali)
app.post("/api/translate", async (req, res) => {
  try {
    const { explanation = "", redFlags = [] } = req.body;

    if (!explanation && redFlags.length === 0) {
      return res.status(400).json({ error: "Nothing to translate." });
    }

    const translateRes = await groq.chat.completions.create({
      model: "openai/gpt-oss-120b",
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: `You are an accurate English-to-Nepali translator for a cybersecurity scam verifier app.
Translate the given "explanation" and each item in "redFlags" into clear, natural Nepali (Devanagari script).
Return ONLY valid JSON with these exact keys:
{
  "explanation": "Nepali translation of the explanation",
  "redFlags": ["Nepali translation of each red flag"]
}`,
        },
        {
          role: "user",
          content: JSON.stringify({ explanation, redFlags }),
        },
      ],
    });

    const translated = JSON.parse(translateRes.choices[0].message.content);
    res.json(translated);
  } catch (err) {
    console.error("Translation error:", err);
    res.status(500).json({ error: "Failed to translate result." });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () =>
  console.log(`Backend running on http://localhost:${PORT}`)
);