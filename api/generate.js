// note記事ジェネレーター API
// 環境変数 ANTHROPIC_API_KEY が必要（Vercelの環境変数に設定）
// MODEL は任意（未設定なら claude-sonnet-5-5）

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
      model: process.env.MODEL || "claude-sonnet-5-5",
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

  const { action, theme, audience, persona, research, direction, pains } = req.body || {};
  if (action !== "review" && !theme)
    return res.status(400).json({ error: "テーマが必要です" });

  try {
    if (action === "pains") {
      const system = `あなたは読者の悩みを掘り下げる企画者です。${RULES}
出力はプレーンテキストのみ。JSONや表は使わない。
悩みは「仮説」として書く。実在の個人の体験談のように断定しない。`;
      const user = `テーマ: ${theme}
読者: ${audience || "（テーマから推定）"}
${research ? `\n類似記事のリサーチ結果（実データ）:\n${research}\n` : ""}
このテーマで「誰の・どんな悩みを解決するのか」を、下の順番で掘り下げてください。

■ 誰の悩みか
年齢・属性・生活の状況を具体的に。どんな場面で、どんな言葉で検索しているかまで書く。

■ 表の悩み（本人が自覚していて、検索する言葉）
3〜5個。本人が実際に打ち込む言葉で書く。

■ 奥の気持ち（表の悩みの裏にある感情）
2〜3文。具体的な場面とセットで。

■ 本当の怖さ（潜在的な悩み・本人がまだ言葉にできていないもの）
3つ。「〜なのではないか」という怖さの形で書く。

■ 刺さる切り口（怖さに対応する、記事の入口になる言葉）
怖さ1つにつき1つ。煽らず、具体的な名詞で。`;
      const text = await callClaude(system, user, 2500);
      return res.status(200).json({ pains: text });
    }

    if (action === "direction") {
      const system = `あなたはnote記事の企画者です。${RULES}
出力はプレーンテキストのみ。JSONや表は使わない。`;
      const user = `テーマ: ${theme}
読者: ${audience || "（テーマから推定）"}
名義・文体: ${persona || "（指定なし）"}

${research ? `類似記事のリサーチ結果（実データ）:\n${research}\n` : "（リサーチ結果なし）\n"}
${pains ? `悩みの掘り下げ（確定版・最優先で踏まえること）:\n${pains}\n` : ""}
このテーマでnote連載を出すときの「方向性」を、下の項目立てで短く書いてください。各項目1〜3文。
- 切り口（市場の類似記事とどこでズラすか。リサーチの反応が多い記事と正面から重なる切り口は避ける）
- 読者の現在地（どんな言葉で検索し、何に困っているか）
- 価格帯（リサーチの価格分布に根拠を置く。根拠のない値付けはしない）
- 無料と有料の境目（無料でどこまで渡し、有料で何を渡すか）
- タイトルの型（リサーチのタイトル傾向を踏まえる）`;
      const text = await callClaude(system, user, 2000);
      return res.status(200).json({ direction: text });
    }

    if (action === "outline") {
      const system = `あなたはnote記事の企画者です。${RULES}
出力はJSONのみ。前後に説明を付けない。`;
      const user = `テーマ: ${theme}
読者: ${audience || "（テーマから推定）"}
名義・文体: ${persona || "（指定なし。一般的な一人称で）"}
${research ? `\n類似記事のリサーチ結果（実データ）:\n${research}` : ""}
${pains ? `\n悩みの掘り下げ（確定版）:\n${pains}` : ""}
${direction ? `\n確定した方向性（最優先で従うこと）:\n${direction}` : ""}

このテーマで、無料note3記事と有料note7記事の企画を作ってください。
- 無料記事は「悩みの現在地・なぜそうなるか・最初の一歩」まで。有料への自然な興味を作る
- 有料記事は連載として積み上がる構成にし、1本ごとに独立して読めるテーマにする
- 有料記事には価格の目安も付ける（方向性とリサーチの価格分布に根拠を置く）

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

    if (action === "review") {
      const { genre, title, body, kind } = req.body;
      if (!body || !body.trim())
        return res.status(400).json({ error: "本文が必要です" });
      if (body.length > 12000)
        return res.status(400).json({ error: "本文が長すぎます（12,000字まで）。記事を分割して推敲してください" });
      const system = `あなたはnote記事の編集者です。${RULES}
推敲の線引き（厳守）:
- 書き手の事実・数字・体験は変えない、足さない。ない体験談を作らない
- 文体と一人称は書き手のまま保つ。別人の文章にしない
- 直すのは、構成の順番・言い回し・冗長さ・無料/有料の境目の置き方だけ
- 保証表現や根拠のない数字は、指摘したうえで推敲版では弱める
出力はJSONのみ。前後に説明を付けない。`;
      const user = `ジャンル: ${genre || "（指定なし）"}
記事の種類: ${kind === "paid" ? "有料記事" : "無料記事"}
タイトル: ${title || "（未定）"}
${research ? `\nこのジャンルの市場データ（実データ）:\n${research}\n` : ""}
【下書き本文】
${body}

この下書きを分析して、推敲してください。

JSON形式:
{"checks":[{"point":"タイトル","mark":"ok または warn","comment":"指摘（市場データがあれば数字で比べる）"},{"point":"冒頭","mark":"","comment":""},{"point":"構成と境目","mark":"","comment":""},{"point":"悩みの深さ","mark":"","comment":""},{"point":"表現チェック","mark":"","comment":"保証表現・根拠のない数字があれば具体的に指す。なければ ok"}],"titleIdeas":["タイトル案1","タイトル案2","タイトル案3"],"openingRewrite":"冒頭（最初の5行程度）の書き直し案","revised":"推敲した全文（本文のみ。タイトルの再掲は不要）"}`;
      const text = await callClaude(system, user, 8000);
      const json = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
      return res.status(200).json(json);
    }

    return res.status(400).json({ error: "unknown action" });
  } catch (e) {
    return res.status(500).json({ error: String(e.message || e) });
  }
}
