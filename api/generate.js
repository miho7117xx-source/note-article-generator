// note記事ジェネレーター API
// 環境変数 ANTHROPIC_API_KEY が必要（Vercelの環境変数に設定）
// MODEL は任意（未設定なら claude-sonnet-4-5）

const RULES = `
執筆ルール（厳守）:
- 根拠のない成功率・販売数・収益額・体験談を作らない
- 「誰でも」「必ず」「絶対稼げる」等の保証表現を使わない
- 対句や標語だけで締めない。具体的な場面・数字・名詞で書く
- 読者の悩みは、本人が使う言葉（検索する言葉）で書く
- 煽らない。約束は「この記事で分かること・できること」までに留める
`;

async function callClaude(system, user, maxTokens) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: process.env.MODEL || "claude-sonnet-4-5",
      max_tokens: maxTokens,
      system,
      messages: [{ role: "user", content: user }],
    }),
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error("Claude API error: " + res.status + " " + t.slice(0, 300));
  }
  const data = await res.json();
  return data.content.map((c) => c.text || "").join("");
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!process.env.ANTHROPIC_API_KEY)
    return res.status(500).json({ error: "ANTHROPIC_API_KEY が未設定です" });

  const { action, theme, audience, persona } = req.body || {};
  if (!theme) return res.status(400).json({ error: "テーマが必要です" });

  try {
    if (action === "outline") {
      const system = `あなたはnote記事の企画者です。${RULES}
出力はJSONのみ。前後に説明を付けない。`;
      const user = `テーマ: ${theme}
読者: ${audience || "（テーマから推定）"}
名義・文体: ${persona || "（指定なし。一般的な一人称で）"}

このテーマで、無料note3記事と有料note7記事の企画を作ってください。
- 無料記事は「悩みの現在地・なぜそうなるか・最初の一歩」まで。有料への自然な興味を作る
- 有料記事は連載として積み上がる構成にし、1本ごとに独立して読めるテーマにする
- 有料記事には価格の目安も付ける（市場の一般的な価格帯で）

JSON形式:
{"concept":"企画全体のコンセプト1文","free":[{"title":"","summary":""}],"paid":[{"title":"","summary":"","price":0}]}`;
      const text = await callClaude(system, user, 3000);
      const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
      return res.status(200).json(json);
    }

    if (action === "article") {
      const { kind, title, summary } = req.body;
      const system = `あなたはnote記事の執筆者です。${RULES}
出力は記事本文のみ（Markdown）。タイトルの再掲は不要、本文から始める。`;
      const user = `テーマ: ${theme}
読者: ${audience || "（テーマから推定）"}
名義・文体: ${persona || "（指定なし）"}
記事の種類: ${kind === "paid" ? "有料記事" : "無料記事"}
記事タイトル: ${title}
記事の概要: ${summary}

この記事の本文を書いてください。
${kind === "paid"
  ? "有料記事として、具体的な手順・型・チェックリストまで踏み込む。目安2,500〜4,000字。"
  : "無料記事として、悩みへの共感→気づき→最初の一歩まで書き、最後に有料連載への自然な一言を置く。目安1,500〜2,500字。"}`;
      const text = await callClaude(system, user, 8000);
      return res.status(200).json({ body: text });
    }

    return res.status(400).json({ error: "unknown action" });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
