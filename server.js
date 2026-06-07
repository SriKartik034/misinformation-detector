const https = require("https");
const http = require("http");
const fs = require("fs");

const GROQ_KEY = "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";
const SERP_KEY = "e93f976ab6f5cf8666b142a60135e0a3d81bda55dd98cafa4980310b268834e4";

function httpsGet(url) {
  return new Promise((resolve, reject) => {
    https.get(url, res => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => resolve(data));
    }).on("error", reject);
  });
}

function httpsPost(hostname, path, headers, payload) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname, path, method: "POST",
      headers: { ...headers, "Content-Length": Buffer.byteLength(payload) }
    };
    const req = https.request(options, res => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => resolve(data));
    });
    req.on("error", reject);
    req.write(payload);
    req.end();
  });
}

async function searchWeb(query) {
  try {
    const encoded = encodeURIComponent(query);
    const url = `https://serpapi.com/search.json?q=${encoded}&api_key=${SERP_KEY}&num=5`;
    const raw = await httpsGet(url);
    const data = JSON.parse(raw);
    const results = data.organic_results || [];
    return results.slice(0, 4).map((r, i) =>
      `Source ${i+1}: ${r.title}\n${r.snippet}`
    ).join("\n\n");
  } catch(e) {
    console.log("Search error:", e.message);
    return "No search results found.";
  }
}

async function askGroq(prompt) {
  const payload = JSON.stringify({
    model: "llama-3.3-70b-versatile",
    messages: [{ role: "user", content: prompt }],
    max_tokens: 600
  });
  const raw = await httpsPost(
    "api.groq.com",
    "/openai/v1/chat/completions",
    { "Content-Type": "application/json", "Authorization": "Bearer " + GROQ_KEY },
    payload
  );
  const parsed = JSON.parse(raw);
  return parsed.choices?.[0]?.message?.content || "No response";
}

const server = http.createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") { res.end(); return; }

  if (req.url === "/" || req.url === "/index.html") {
    fs.readFile("index.html", (err, data) => {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(data);
    });
    return;
  }

  if (req.url === "/analyze" && req.method === "POST") {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", async () => {
      try {
        const { text } = JSON.parse(body);
        console.log("Analyzing:", text);

        const isLink = text.startsWith("http://") || text.startsWith("https://");
        if (isLink) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ result: "LINK_DETECTED" }));
          return;
        }

        console.log("Searching web...");
        const searchResults = await searchWeb(text);
        console.log("Search done. Asking Groq...");

        const prompt = `You are a professional fact-checker. A user submitted this claim:

"${text}"

Here are real web search results about this topic:
${searchResults}

Based on these search results, analyze the claim:
1. VERDICT: Is it TRUE, FALSE, MISLEADING, or UNVERIFIABLE?
2. EXPLANATION: What do the sources say? Be specific and cite the sources.
3. RED FLAGS: Any signs of misinformation?
4. RECOMMENDATION: What should the reader do?

Be direct, clear and helpful.`;

        const reply = await askGroq(prompt);
        console.log("Done!");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ result: reply }));
      } catch(e) {
        console.log("Error:", e.message);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ result: "Error: " + e.message }));
      }
    });
    return;
  }
});

server.listen(3000, () => console.log("Running at http://localhost:3000"));