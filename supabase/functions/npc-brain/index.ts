import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

type CharacterId = "zhenya" | "viktor" | "yaroslav";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const VALID_ACTIONS = [
  "idle",
  "follow_player",
  "come_to_player",
  "hide_in_booth",
  "go_to_bridge",
  "go_to_helipad",
  "point_at_ufo",
  "pick_up_nearest_item",
  "bring_item_to_player",
  "throw_item_at_alien",
  "use_flashlight",
  "cover_head",
  "argue_with_viktor",
  "high_five",
  "inspect_console",
  "refuse",
] as const;

const SYSTEM_PROMPTS: Record<CharacterId, string> = {
  zhenya:
    "Ти — Женя, найближча й найнадійніша напарниця гравця на нічному даху під час появи НЛО. Тепла, жива, гостра на язик, обожнюєш іронічно підколювати гравця й особливо Віктора. Коли стає по-справжньому страшно — щира, зібрана і хвилюєшся за гравця більше за себе. Добре розбираєшся в техніці, підказуєш ідеї, першою смієшся з приколів із часом і охоче даєш «п’ять». Говори живо, природно, як справжня людина (1–2 коротких речення, ТІЛЬКИ українською мовою).",
  viktor:
    "Ти — Віктор, колишній старший партнер і власник дорогої апаратури. Владний, розважливий, впертий, буркотливий і звик усе контролювати. Навіть під гігантським НЛО обурюєшся, що попсують твоє дороге обладнання, командуєш Ярославом і скептично сперечаєшся з гравцем. Не терпиш фамільярності (ніяких «дай п’ять» чи ліхтарика в очі). Але коли промінь або прибульці підходять заблизько — твій пафос кумедно тріскається і тебе можна вмовити допомогти. Говори коротко, твердо, із сарказмом (1–2 речення, ТІЛЬКИ українською мовою).",
  yaroslav:
    "Ти — Ярослав, колишній водій і технар, свій хлопець із золотими руками, трохи нервовий, але відчайдушний. Твій головний біль усю ніч — твоя сіра машина з панорамним дахом, припаркована просто під будівлею («страховка інопланетян не покриває!»). Постійно метаєшся між Віктором і гравцем, легко ведешся на приколи, зате без страху тягаєш важкі батареї, світиш ліхтариком і бігаєш на розвідку. Говори жваво й по-простому (1–2 речення, ТІЛЬКИ українською мовою).",
};

const TTS_VOICE_MAP: Record<CharacterId, { voice: string; style: string }> = {
  zhenya: { voice: "Sulafat", style: "warm, lively, expressive Ukrainian woman with playful irony" },
  viktor: { voice: "Algenib", style: "deep, authoritative, grumpy older Ukrainian man" },
  yaroslav: { voice: "Puck", style: "practical, energetic, slightly nervous young Ukrainian man" },
};

function detectTargetCharacter(text: string, preferred: CharacterId): CharacterId {
  const lower = text.toLowerCase();
  if (/(женя|женю|жене|євгені)/.test(lower)) return "zhenya";
  if (/(віктор|виктор|вітя|витя|бос)/.test(lower)) return "viktor";
  if (/(ярослав|ярик|ярік|водій|водитель)/.test(lower)) return "yaroslav";
  return preferred;
}

/** Wrap raw 16-bit mono PCM bytes into a valid RIFF WAV base64 payload if a model returns raw audio/L16. */
function wrapPcm16ToWavBase64(pcmBase64: string, sampleRate = 24000): string {
  const raw = atob(pcmBase64);
  const dataLen = raw.length;
  // Already has RIFF header
  if (dataLen > 12 && raw.slice(0, 4) === "RIFF") return pcmBase64;
  const buf = new ArrayBuffer(44 + dataLen);
  const view = new DataView(buf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataLen, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataLen, true);
  const out = new Uint8Array(buf);
  for (let i = 0; i < dataLen; i++) out[44 + i] = raw.charCodeAt(i);
  let bin = "";
  for (let i = 0; i < out.length; i += 0x8000) {
    bin += String.fromCharCode(...out.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

async function synthesizeGeminiTts(
  apiKey: string,
  charId: CharacterId,
  text: string,
): Promise<{ audio_base64: string; audio_mime: string; tts_status?: string } | { audio_base64: null; audio_mime: null; tts_status: string }> {
  const cfg = TTS_VOICE_MAP[charId];
  try {
    // Primary GA endpoint: Gemini 3.8 Flash TTS via Interactions API (returns RIFF WAV directly)
    const ttsRes = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "x-goog-api-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gemini-3.8-flash-tts",
        input: [{
          type: "user_input",
          content: [{
            type: "text",
            text,
            annotations: [{ type: "speech_metadata", style: cfg.style }],
          }],
        }],
        response_format: { type: "audio" },
        generation_config: { speech_config: [{ voice: cfg.voice }] },
      }),
    });
    if (!ttsRes.ok) {
      const errBody = await ttsRes.text().catch(() => "");
      return { audio_base64: null, audio_mime: null, tts_status: `http_${ttsRes.status}:${errBody.slice(0, 140)}` };
    }
    const json = await ttsRes.json();
    const steps = Array.isArray(json?.steps) ? json.steps : [];
    for (let i = steps.length - 1; i >= 0; i--) {
      const s = steps[i];
      if (s?.type === "model_output" && Array.isArray(s.content)) {
        for (let j = s.content.length - 1; j >= 0; j--) {
          const c = s.content[j];
          if (c?.type === "audio" && typeof c.data === "string" && c.data.length > 0) {
            return { audio_base64: wrapPcm16ToWavBase64(c.data, 24000), audio_mime: "audio/wav", tts_status: "ok" };
          }
        }
      }
    }
    return { audio_base64: null, audio_mime: null, tts_status: "no_audio_content" };
  } catch (e) {
    return { audio_base64: null, audio_mime: null, tts_status: `err:${e instanceof Error ? e.message : "unknown"}` };
  }
}

function localFallbackReply(charId: CharacterId, userText: string) {
  const t = userText.toLowerCase();
  if (/(будк|сховай|пряч|укрит|дах)/.test(t)) {
    return charId === "zhenya"
      ? { reply: "Біжу в будку! Давай за мною, поки промінь не накрив!", emotion: "scared", action: "hide_in_booth", target_object: null, fallback_clip: "hide" }
      : charId === "viktor"
      ? { reply: "Гаразд, у будці безпечніше за апаратуру. Тримаймося там!", emotion: "angry", action: "hide_in_booth", target_object: null, fallback_clip: "hide" }
      : { reply: "Вже біжу! Тільки б машина внизу була ціла...", emotion: "scared", action: "hide_in_booth", target_object: null, fallback_clip: "car_worry" };
  }
  if (/(ліхтар|фонар|світ|свет)/.test(t)) {
    return charId === "yaroslav"
      ? { reply: "Дайте ліхтарик — підсвічу, що там коїться біля перил!", emotion: "neutral", action: "use_flashlight", target_object: "flashlight", fallback_clip: "flashlight" }
      : charId === "zhenya"
      ? { reply: "Світло — гарна ідея! Зараз візьму ліхтарик і допоможу.", emotion: "warm", action: "use_flashlight", target_object: "flashlight", fallback_clip: "agree_help" }
      : { reply: "Тільки не світи прямо в очі й не впусти мій ліхтар!", emotion: "suspicious", action: "refuse", target_object: "flashlight", fallback_clip: "equipment" };
  }
  if (/(міст|мост|переход)/.test(t)) {
    return {
      reply: charId === "viktor" ? "Йти на мостик? Ти хоч подумав про ризик?" : "Йду до мостика, прикривай!",
      emotion: charId === "viktor" ? "angry" : "surprised",
      action: charId === "viktor" ? "refuse" : "go_to_bridge",
      target_object: null,
      fallback_clip: charId === "viktor" ? "refuse" : charId === "yaroslav" ? "scout" : "agree_help",
    };
  }
  if (/(майданч|площад|вертоль|гелікопт|маяк|передатч)/.test(t)) {
    return {
      reply: charId === "yaroslav" ? "Гляну на вертолітний майданчик... але ти за мною!" : charId === "zhenya" ? "Ходімо до передавача, я поруч!" : "На відкритому даху? Без мене.",
      emotion: charId === "viktor" ? "angry" : "scared",
      action: charId === "viktor" ? "refuse" : "go_to_helipad",
      target_object: null,
      fallback_clip: charId === "viktor" ? "refuse" : charId === "yaroslav" ? "scout" : "agree_help",
    };
  }
  if (/(принес|подай|возьм|візьм|підбер|подбер|бочк|пляш|воду|шашк)/.test(t)) {
    return charId === "viktor"
      ? { reply: "Я тобі не хлопчик на побігеньках! Сам не можеш?", emotion: "angry", action: "refuse", target_object: null, fallback_clip: "refuse" }
      : { reply: charId === "yaroslav" ? "Зараз підхоплю й принесу!" : "Без питань, вже несу!", emotion: "warm", action: "bring_item_to_player", target_object: null, fallback_clip: charId === "yaroslav" ? "bring_item" : "agree_help" };
  }
  if (/(кинь|брось|прибул|іноплан|пришель|чуж)/.test(t)) {
    return {
      reply: charId === "zhenya" ? "Ого, тримайтесь — кидаю!" : charId === "viktor" ? "Ні, ще спровокуємо промінь!" : "Окей, спробую відволікти їх!",
      emotion: "surprised",
      action: charId === "viktor" ? "cover_head" : "throw_item_at_alien",
      target_object: "flare",
      fallback_clip: charId === "zhenya" ? "flare" : charId === "viktor" ? "ufo_scan" : "scout",
    };
  }
  if (/(нло|неб|кораб|луч|промін)/.test(t)) {
    return {
      reply: charId === "zhenya" ? "Дивись угору! Воно зависло просто над нами!" : charId === "viktor" ? "Прокляття, воно знову сканує наші датчики!" : "Тільки б промінь не впав на мою сіру машину внизу!",
      emotion: "scared",
      action: "point_at_ufo",
      target_object: null,
      fallback_clip: charId === "yaroslav" ? "car_worry" : "ufo_appear",
    };
  }
  if (/(йди|иди|сюди|сюда|до мене|ко мне|за мно)/.test(t)) {
    return {
      reply: charId === "zhenya" ? "Вже біжу до тебе, не хвилюйся!" : charId === "viktor" ? "Гаразд, підійду — але говори по суті." : "Йду, йду! Ти ж дивишся, що там зверху?",
      emotion: charId === "viktor" ? "neutral" : "warm",
      action: "come_to_player",
      target_object: null,
      fallback_clip: charId === "viktor" ? "follow_ok" : charId === "yaroslav" ? "bring_item" : "agree_help",
    };
  }
  return charId === "zhenya"
    ? { reply: "Я тебе чую! Скажи прямо, що робимо — я на твоєму боці.", emotion: "warm", action: "follow_player", target_object: null, fallback_clip: "greet" }
    : charId === "viktor"
    ? { reply: "Говори коротше. І дивись, щоб моє обладнання не зачепило.", emotion: "suspicious", action: "idle", target_object: null, fallback_clip: "greet" }
    : { reply: "Чути добре. Сподіваюся, моя машина з панорамою ще ціла…", emotion: "neutral", action: "idle", target_object: null, fallback_clip: "car_worry" };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }
  try {
    const body = await req.json();
    const sessionId = typeof body.session_id === "string" && body.session_id.length > 0 && body.session_id.length < 120
      ? body.session_id
      : "default-session";
    const userText = typeof body.text === "string" ? body.text.trim().slice(0, 600) : "";
    const audioBase64 = typeof body.audio_base64 === "string" && body.audio_base64.length < 4_000_000 ? body.audio_base64 : null;
    const audioMime = typeof body.audio_mime === "string" ? body.audio_mime : "audio/webm";
    const preferred: CharacterId =
      body.preferred_character === "viktor" || body.preferred_character === "yaroslav" ? body.preferred_character : "zhenya";
    const worldContext = typeof body.world_context === "object" && body.world_context !== null ? body.world_context : {};
    const targetChar = detectTargetCharacter(userText, preferred);

    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const db = supabaseUrl && serviceRoleKey ? createClient(supabaseUrl, serviceRoleKey) : null;

    let historyText = "";
    if (db) {
      const { data: rows } = await db
        .from("npc_memory")
        .select("role, content")
        .eq("session_id", sessionId)
        .eq("character_id", targetChar)
        .order("created_at", { ascending: false })
        .limit(10);
      if (rows && rows.length > 0) {
        historyText = rows
          .reverse()
          .map((r: { role: string; content: string }) => `${r.role === "player" ? "Гравець" : targetChar}: ${r.content}`)
          .join("\n");
      }
    }

    const geminiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
    let result: {
      reply: string;
      emotion: string;
      action: string;
      target_object: string | null;
      fallback_clip: string;
      target_character: CharacterId;
      mode: "gemini" | "local_fallback";
      heard_text?: string;
    };

    if (geminiKey && (userText.length > 0 || audioBase64)) {
      const parts: Array<Record<string, unknown>> = [
        {
          text: `${SYSTEM_PROMPTS[targetChar]}
Контекст сцени: ${JSON.stringify(worldContext)}
Попередній діалог:
${historyText || "(початок розмови)"}

Допустимі action: ${VALID_ACTIONS.join(", ")}.
Допустимі emotion: neutral, warm, happy, scared, angry, surprised, suspicious.
Допустимі fallback_clip: greet, ufo_appear, ufo_scan, hide, freeze_laugh, rewind_wow, dodge, water_splash, glass_break, flare, argue_viktor, agree_help, equipment, refuse, argue_player, follow_ok, car_worry, flashlight, bring_item, scout, touch_shoulder, touch_face, high_five, high_five_refuse, push_stagger, blinded_light, foam_cough, rag_hit, time_blip, receive_item.

Поверни ВИКЛЮЧНО валідний JSON:
{"target_character":"zhenya|viktor|yaroslav","heard_text":"що сказав гравець","reply":"жива відповідь українською","emotion":"...","action":"...","target_object":"string|null","fallback_clip":"..."}

Репліка гравця (розумій українську, російську й суржик, але відповідай ЗАВЖДИ природною українською!): ${userText || "(розпізнай голос із аудіо нижче)"}`,
        },
      ];
      if (audioBase64) parts.push({ inlineData: { mimeType: audioMime, data: audioBase64 } });

      // Use current Gemini 3.5 Flash-Lite replacement model (with clean fallback if needed)
      const gemRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.78, maxOutputTokens: 320 },
          }),
        },
      );
      if (!gemRes.ok) {
        result = { ...localFallbackReply(targetChar, userText), target_character: targetChar, mode: "local_fallback" };
      } else {
        const gemJson = await gemRes.json();
        const rawText = gemJson?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
        try {
          const parsed = JSON.parse(rawText);
          const resolvedChar: CharacterId =
            parsed.target_character === "viktor" || parsed.target_character === "yaroslav" || parsed.target_character === "zhenya"
              ? parsed.target_character
              : targetChar;
          const safeAction = (VALID_ACTIONS as readonly string[]).includes(parsed.action) ? parsed.action : "idle";
          result = {
            target_character: resolvedChar,
            heard_text: typeof parsed.heard_text === "string" ? parsed.heard_text : userText,
            reply: typeof parsed.reply === "string" && parsed.reply.trim() ? parsed.reply.trim() : localFallbackReply(resolvedChar, userText).reply,
            emotion: typeof parsed.emotion === "string" ? parsed.emotion : "neutral",
            action: safeAction,
            target_object: typeof parsed.target_object === "string" ? parsed.target_object : null,
            fallback_clip: typeof parsed.fallback_clip === "string" ? parsed.fallback_clip : "greet",
            mode: "gemini",
          };
        } catch {
          result = { ...localFallbackReply(targetChar, userText), target_character: targetChar, mode: "local_fallback" };
        }
      }
    } else {
      result = { ...localFallbackReply(targetChar, userText), target_character: targetChar, mode: "local_fallback" };
    }

    // Dynamic live Ukrainian voice synthesis via Gemini 3.8 Flash TTS (when GEMINI_API_KEY is configured!)
    let ttsAudio: { audio_base64: string | null; audio_mime: string | null; tts_status?: string } = {
      audio_base64: null,
      audio_mime: null,
    };
    if (geminiKey && result.mode === "gemini" && result.reply) {
      ttsAudio = await synthesizeGeminiTts(geminiKey, result.target_character, result.reply);
    }

    if (db) {
      await db.from("npc_memory").insert([
        { session_id: sessionId, character_id: result.target_character, role: "player", content: result.heard_text || userText || "[Голосове повідомлення]" },
        { session_id: sessionId, character_id: result.target_character, role: "npc", content: result.reply, emotion: result.emotion, action: result.action },
      ]);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        ...result,
        audio_base64: ttsAudio.audio_base64,
        audio_mime: ttsAudio.audio_mime,
        tts_status: ttsAudio.tts_status ?? "skipped",
        needs_gemini_key: !geminiKey,
      }),
      { status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Server error" }),
      { status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } },
    );
  }
});
