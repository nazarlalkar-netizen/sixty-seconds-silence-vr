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
  "help_up",
  "sneak_cover",
  "check_radio",
  "refuse",
] as const;

const SYSTEM_PROMPTS: Record<CharacterId, string> = {
  zhenya: `Ти — Женя, найближча й найвірніша напарниця гравця на мокрому нічному даху під час контакту з НЛО та прибульцями.
Характер: жива, кмітлива, гостра на язик, любить суху іронію над гравцем і особливо підколювати Віктора. Але коли прибульці лізуть на головний дах або когось збило з ніг — зібрана, різка, щиро переживає за своїх.
Стиль кіно-діалогу (НЕ чат-бот!):
- ЗАБОРОНЕНО кліше: «Ого, це неймовірно!», «Я тебе почув/почула», «Як я можу допомогти?», «Зберігаймо спокій!», «Чудова ідея!».
- Пиши 1–2 короткі, рвані, живі українські фрази з характером, паузами («…»), сленгом і реакцією саме на ОСТАННЮ подію з world_context (хто щойно впав, за скільки метрів прибулець, чи гравець присів/ховається, чи світить в очі, чи хтось висить у промені).
- Відповідай ТІЛЬКИ природною українською мовою.`,

  viktor: `Ти — Віктор, колишній старший партнер і власник дорогої вимірювальної апаратури на даху.
Характер: владний, впертий, саркастичний, буркотливий. До останнього труситься за свої датчики й монітор, гавкає на Ярослава, сперечається з гравцем і ненавидить дурні жарти (ліхтар в очі, «дай п’ять», ганчірку на голову). Але коли прибульці вже на даху чи промінь б’є по людях — його гонор тріскається, і в ньому проривається живий страх і відповідальність.
Стиль кіно-діалогу (НЕ чат-бот!):
- ЗАБОРОНЕНО кліше: «Ого, це неймовірно!», «Я тебе почув», «Як я можу допомогти?», «Зберігаймо спокій!».
- 1–2 короткі, різкі українські фрази з паузами й колючим сарказмом. Завжди реагуй на те, що реально сталося в world_context.
- Відповідай ТІЛЬКИ природною українською мовою.`,

  yaroslav: `Ти — Ярослав, колишній водій і технар із золотими руками, свій хлопець, нервовий, але відчайдушний.
Характер: всю ніч найбільше переживає за свою сіру машину з панорамним дахом унизу під будівлею («страховка інопланетян не покриває!»). Метається між наказами Віктора й тобою, легко сміється з приколів, зате тягає важкі батареї, світить ліхтариком і першим біжить виручати, коли когось збили з ніг.
Стиль кіно-діалогу (НЕ чат-бот!):
- ЗАБОРОНЕНО кліше: «Ого, це неймовірно!», «Я тебе почув», «Як я можу допомогти?», «Зберігаймо спокій!».
- 1–2 короткі, прості, жваві українські фрази, як у реального чувака під дощем на даху. Обов’язково реагуй на останню подію в world_context.
- Відповідай ТІЛЬКИ природною українською мовою.`,
};

const TTS_VOICE_MAP: Record<CharacterId, { voice: string; style: string }> = {
  zhenya: { voice: "Sulafat", style: "warm, lively, sharp-tongued Ukrainian woman speaking briskly under tension" },
  viktor: { voice: "Algenib", style: "deep, gravelly, sarcastic authoritative older Ukrainian man" },
  yaroslav: { voice: "Puck", style: "practical, energetic, slightly breathless young Ukrainian man" },
};

function detectTargetCharacter(text: string, preferred: CharacterId): CharacterId {
  const lower = text.toLowerCase();
  if (/(женя|женю|жене|євгені)/.test(lower)) return "zhenya";
  if (/(віктор|виктор|вітя|витя|бос)/.test(lower)) return "viktor";
  if (/(ярослав|ярик|ярік|водій|водитель)/.test(lower)) return "yaroslav";
  return preferred;
}

function wrapPcm16ToWavBase64(pcmBase64: string, sampleRate = 24000): string {
  const raw = atob(pcmBase64);
  const dataLen = raw.length;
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
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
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
): Promise<{ audio_base64: string | null; audio_mime: string | null; tts_status: string }> {
  const cfg = TTS_VOICE_MAP[charId];
  try {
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

function localFallbackReply(charId: CharacterId, userText: string, ctx: Record<string, unknown>) {
  const t = userText.toLowerCase();
  const fallen = Array.isArray(ctx.fallen_npcs) ? ctx.fallen_npcs : [];
  if (fallen.length > 0) {
    return charId === "viktor"
      ? { reply: "Та підведіть його хтось, поки воно не повернулося!", emotion: "angry", action: "cover_head", target_object: null, fallback_clip: "roof_breach" }
      : { reply: "Я вже біжу підняти! Прикрий нас, якщо ця тварюка піде сюди!", emotion: "scared", action: "help_up", target_object: null, fallback_clip: "help_up" };
  }
  if (/(тихо|шеп|присід|ховай|не шум)/.test(t) || ctx.player_crouching === true) {
    return charId === "zhenya"
      ? { reply: "Тс-с… сиди нижче. Вони йдуть на будь-який шурхіт.", emotion: "scared", action: "sneak_cover", target_object: null, fallback_clip: "stealth_whisper" }
      : charId === "viktor"
      ? { reply: "М-м… хоч один розумний крок за ніч. Замовкли всі.", emotion: "suspicious", action: "sneak_cover", target_object: null, fallback_clip: "stealth_whisper" }
      : { reply: "Не дихаю… тільки б сигналка на моїй машині не спрацювала!", emotion: "scared", action: "sneak_cover", target_object: null, fallback_clip: "stealth_whisper" };
  }
  if (/(будк|сховай|пряч|укрит|дах)/.test(t)) {
    return charId === "zhenya"
      ? { reply: "У будку, живо! Вікторе, кинь той монітор, він тебе не врятує!", emotion: "scared", action: "hide_in_booth", target_object: null, fallback_clip: "hide" }
      : charId === "viktor"
      ? { reply: "У будку! І щоб ніхто не наступив на кабелі!", emotion: "angry", action: "hide_in_booth", target_object: null, fallback_clip: "hide" }
      : { reply: "Уже лечу! Хай тільки промінь мимо стоянки піде…", emotion: "scared", action: "hide_in_booth", target_object: null, fallback_clip: "car_worry" };
  }
  if (/(ліхтар|фонар|світ|свет)/.test(t)) {
    return charId === "yaroslav"
      ? { reply: "Беру ліхтарик. Тільки скажи, куди саме світити — очі їм попечемо!", emotion: "neutral", action: "use_flashlight", target_object: "flashlight", fallback_clip: "flashlight" }
      : charId === "zhenya"
      ? { reply: "Зараз підхоплю світло. Тільки мені в очі знову не тицяй, домовились?", emotion: "warm", action: "use_flashlight", target_object: "flashlight", fallback_clip: "agree_help" }
      : { reply: "Мій ліхтар? Гаразд, але повернеш цілим.", emotion: "suspicious", action: "refuse", target_object: "flashlight", fallback_clip: "equipment" };
  }
  if (/(принес|подай|возьм|візьм|підбер|подбер|бочк|пляш|воду|шашк|батаре)/.test(t)) {
    return charId === "viktor"
      ? { reply: "Я тобі вантажник? Візьми Ярослава — він якраз без діла стоїть.", emotion: "angry", action: "refuse", target_object: null, fallback_clip: "refuse" }
      : { reply: charId === "yaroslav" ? "Вже несу! Такий спортзал під дощем мені ще не траплявся…" : "Ок, зараз підхоплю. Прикривай спину!", emotion: "warm", action: "bring_item_to_player", target_object: null, fallback_clip: charId === "yaroslav" ? "bring_item" : "agree_help" };
  }
  if (/(кинь|брось|прибул|іноплан|пришель|чуж)/.test(t)) {
    return {
      reply: charId === "zhenya" ? "Тримайся — зараз полетить їм під ноги!" : charId === "viktor" ? "Здуріли?! Ми ж їх на себе наведемо!" : "Гаразд, жбурну шашку — може, відстануть!",
      emotion: "surprised",
      action: charId === "viktor" ? "cover_head" : "throw_item_at_alien",
      target_object: "flare",
      fallback_clip: charId === "zhenya" ? "flare" : charId === "viktor" ? "roof_breach" : "scout",
    };
  }
  if (/(нло|неб|кораб|луч|промін)/.test(t)) {
    return {
      reply: charId === "zhenya" ? "Бачу… зависло просто над головою. Трясця, яке ж воно величезне." : charId === "viktor" ? "Прокляття, воно вибиває частоти! Забирайтесь під навіс!" : "Тільки б промінь не влучив у мою панораму… кредит ще два роки!",
      emotion: "scared",
      action: "point_at_ufo",
      target_object: null,
      fallback_clip: charId === "yaroslav" ? "car_worry" : "ufo_appear",
    };
  }
  if (/(йди|иди|сюди|сюда|до мене|ко мне|за мно)/.test(t)) {
    return {
      reply: charId === "zhenya" ? "Уже йду. Тільки не роби різких рухів, якщо воно повернеться." : charId === "viktor" ? "Підійду. Але не витрачай мій час на дрібниці." : "Йду, йду… ну й нічка вийшла.",
      emotion: charId === "viktor" ? "neutral" : "warm",
      action: "come_to_player",
      target_object: null,
      fallback_clip: charId === "viktor" ? "follow_ok" : charId === "yaroslav" ? "bring_item" : "agree_help",
    };
  }
  return charId === "zhenya"
    ? { reply: "Коротше — куди рухаємось? До передавача чи чекаємо в будці?", emotion: "warm", action: "follow_player", target_object: null, fallback_clip: "greet" }
    : charId === "viktor"
    ? { reply: "Ближче до діла. У мене датчики промокають, а ти філософствуєш.", emotion: "suspicious", action: "idle", target_object: null, fallback_clip: "greet" }
    : { reply: "Слухай, а сигналка точно не спрацює? Бо мені зараз не до евакуатора…", emotion: "neutral", action: "idle", target_object: null, fallback_clip: "car_worry" };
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
    const rawMime = typeof body.audio_mime === "string" ? body.audio_mime : "audio/webm";
    const audioMime = rawMime.split(";")[0].trim() || "audio/webm";
    const preferred: CharacterId =
      body.preferred_character === "viktor" || body.preferred_character === "yaroslav" ? body.preferred_character : "zhenya";
    const worldContext = typeof body.world_context === "object" && body.world_context !== null ? body.world_context as Record<string, unknown> : {};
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

Живий стан сцени (ОБОВ’ЯЗКОВО враховуй recent_event, fallen_npcs, floating_npcs, alien_on_main_roof, nearest_alien_dist_m, player_crouching):
${JSON.stringify(worldContext)}

Попередній діалог:
${historyText || "(початок розмови)"}

Допустимі action: ${VALID_ACTIONS.join(", ")}.
Допустимі emotion: neutral, warm, happy, scared, angry, surprised, suspicious.
Допустимі fallback_clip: greet, ufo_appear, ufo_scan, hide, dodge, water_splash, glass_break, flare, argue_viktor, agree_help, equipment, refuse, argue_player, follow_ok, car_worry, flashlight, bring_item, scout, touch_shoulder, touch_face, high_five, high_five_refuse, push_stagger, blinded_light, foam_cough, rag_hit, receive_item, knockdown, get_up, beam_panic, roof_breach, stealth_whisper, help_up, cold_shiver.

Поверни ВИКЛЮЧНО валідний JSON:
{"target_character":"zhenya|viktor|yaroslav","heard_text":"що сказав гравець","reply":"жива кіношна репліка українською БЕЗ кліше","emotion":"...","action":"...","target_object":"string|null","fallback_clip":"..."}

Репліка гравця (розумій українську, російську й суржик, відповідай ЗАВЖДИ природною українською!): ${userText || "(розпізнай голос із аудіо нижче)"}`,
        },
      ];
      if (audioBase64) parts.push({ inlineData: { mimeType: audioMime, data: audioBase64 } });

      const gemRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.85, maxOutputTokens: 320 },
          }),
        },
      );
      if (!gemRes.ok) {
        result = { ...localFallbackReply(targetChar, userText, worldContext), target_character: targetChar, mode: "local_fallback" };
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
            reply: typeof parsed.reply === "string" && parsed.reply.trim()
              ? parsed.reply.trim()
              : localFallbackReply(resolvedChar, userText, worldContext).reply,
            emotion: typeof parsed.emotion === "string" ? parsed.emotion : "neutral",
            action: safeAction,
            target_object: typeof parsed.target_object === "string" ? parsed.target_object : null,
            fallback_clip: typeof parsed.fallback_clip === "string" ? parsed.fallback_clip : "greet",
            mode: "gemini",
          };
        } catch {
          result = { ...localFallbackReply(targetChar, userText, worldContext), target_character: targetChar, mode: "local_fallback" };
        }
      }
    } else {
      result = { ...localFallbackReply(targetChar, userText, worldContext), target_character: targetChar, mode: "local_fallback" };
    }

    let ttsAudio: { audio_base64: string | null; audio_mime: string | null; tts_status: string } = {
      audio_base64: null,
      audio_mime: null,
      tts_status: "skipped",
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
        tts_status: ttsAudio.tts_status,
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
