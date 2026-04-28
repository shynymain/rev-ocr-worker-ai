export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (request.method === "GET") {
      return Response.json(
        {
          ok: true,
          message: "Rev OCR Worker AI is running",
          path: url.pathname,
          endpoint: "/api/ocr",
          method: "POST image file as FormData field: file",
          aiBinding: !!env.AI,
        },
        { headers: corsHeaders }
      );
    }

    if (url.pathname !== "/api/ocr") {
      return Response.json(
        { ok: false, error: "Not found. Use /api/ocr" },
        { status: 404, headers: corsHeaders }
      );
    }

    if (request.method !== "POST") {
      return Response.json(
        { ok: false, error: "POST only" },
        { status: 405, headers: corsHeaders }
      );
    }

    try {
      if (!env.AI) {
        return Response.json(
          { ok: false, error: "Workers AI binding 'AI' が未設定です。BindingsでWorkers AIをAI名で追加してください。" },
          { status: 500, headers: corsHeaders }
        );
      }

      const formData = await request.formData();
      const file = formData.get("file");
      const mode = String(formData.get("mode") || "auto");

      if (!file || typeof file.arrayBuffer !== "function") {
        return Response.json(
          { ok: false, error: "画像ファイルがありません。FormDataの file に画像を入れてください。" },
          { status: 400, headers: corsHeaders }
        );
      }

      const imageBytes = new Uint8Array(await file.arrayBuffer());

      const prompt = buildPrompt(mode);

      const aiResult = await env.AI.run("@cf/meta/llama-3.2-11b-vision-instruct", {
        image: imageBytes,
        temperature: 0,
        max_tokens: 1800,
        prompt,
      });

      const text = extractText(aiResult);
      const parsed = safeJsonParse(text);

      return Response.json(
        {
          ok: true,
          mode,
          raw: text,
          data: parsed || aiResult,
        },
        { headers: corsHeaders }
      );
    } catch (e) {
      return Response.json(
        { ok: false, error: e?.message || String(e) },
        { status: 500, headers: corsHeaders }
      );
    }
  },
};

function buildPrompt(mode) {
  const common = `あなたは競馬画像専用OCRです。説明文は禁止。必ずJSONだけで返してください。不明な値は空文字または?にしてください。馬番は先頭の数字として扱ってください。`;

  if (mode === "odds") {
    return `${common}
単勝オッズ画像から、馬番・馬名・単勝オッズを抽出してください。人気はオッズ昇順で計算してください。同率オッズは同順位、次順位は飛ばしてください。
形式:
{
  "type":"odds",
  "horses":[{"number":"","name":"","odds":"","popularity":""}]
}`;
  }

  if (mode === "result") {
    return `${common}
レース結果と払戻画像から、1着・2着・3着、馬連、3連複、払戻金額を抽出してください。同着や複数通りがある場合は配列で全て返してください。
形式:
{
  "type":"result",
  "finish":[{"place":"1","number":"","name":""},{"place":"2","number":"","name":""},{"place":"3","number":"","name":""}],
  "payouts":{"umaren":[{"combo":"","yen":""}],"sanrenpuku":[{"combo":"","yen":""}]}
}`;
  }

  if (mode === "runs") {
    return `${common}
出馬表画像から、枠・馬番・馬名・前走・前2走・前3走を抽出してください。取消/中止/除外は0として扱ってください。
形式:
{
  "type":"runs",
  "horses":[{"frame":"","number":"","name":"","last1":"","last2":"","last3":""}]
}`;
  }

  return `${common}
画像の内容を自動判定し、競馬データを抽出してください。出馬表なら枠・馬番・馬名・前走・前2走・前3走、オッズなら馬番・馬名・単勝オッズ・人気、結果なら1〜3着と払戻を抽出してください。
形式:
{
  "type":"auto|entry|runs|odds|result|race",
  "race":{"date":"","place":"","name":"","grade":"","surface":"","distance":"","condition":"","age":"","headcount":""},
  "horses":[{"frame":"","number":"","name":"","last1":"","last2":"","last3":"","odds":"","popularity":""}],
  "result":{"finish":[{"place":"","number":"","name":""}],"payouts":{"umaren":[{"combo":"","yen":""}],"sanrenpuku":[{"combo":"","yen":""}]}}
}`;
}

function extractText(result) {
  if (typeof result === "string") return result;
  if (result?.response) return String(result.response);
  if (result?.description) return String(result.description);
  if (result?.text) return String(result.text);
  return JSON.stringify(result);
}

function safeJsonParse(text) {
  try {
    return JSON.parse(text);
  } catch (_) {
    const match = String(text).match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch (_) {
      return null;
    }
  }
         }
