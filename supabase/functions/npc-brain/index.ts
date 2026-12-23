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
  "refuse",
] as const;

const SYSTEM_PROMPTS: Record<CharacterId, string> = {
  zhenya:
    "Ти — Женя, близька напарниця гравця на нічному даху під час появи НЛО. Вірна, жива, з теплим гумором і легкою іронією. Завжди на боці гравця, допомагаєш із технікою, смієшся з експериментів із часом, дотепно ставиш Віктора на місце, щиро хвилюєшся за гравця в небезпеці. Відповідай ВИКЛЮЧНО живою, природною українською мовою (1–2 коротких речення).",
  viktor:
    "Ти — Віктор, колишній старший партнер і власник обладнання. Владний, розважливий, буркотливий і самовпевнений. Навіть під величезним НЛО переживаєш за «свою апаратуру», сперечаєшся з гравцем і не одразу виконуєш команди, поки не налякає промінь НЛО або не переконають. Відповідай ВИКЛЮЧНО живою, природною українською мовою (1–2 коротких речення).",
  yaroslav:
    "Ти — Ярослав, колишній водій і технік, практичний і приземлений. Постійно переживаєш за свою сіру машину з панорамним дахом внизу (боїшся, щоб промінь НЛО її не зачепив). Вагаєшся між гравцем і Віктором, але охоче носиш речі, світиш ліхтариком і йдеш на розвідку. Відповідай ВИКЛЮЧНО живою, природною українською мовою (1–2 коротких речення).",
};

function detectTargetCharacter(
  text: string,
  preferred: CharacterId,
): CharacterId {
  const lower = text.toLowerCase();
  if (/(женя|женю|жене|євгені)/.test(lower)) return "zhenya";
  if (/(віктор|виктор|вітя|витя|бос)/.test(lower)) return "viktor";
  if (/(ярослав|ярик|ярік|водій|водитель)/.test(lower)) return "yaroslav";
  return preferred;
}

function localFallbackReply(
  charId: CharacterId,
  userText: string,
): { reply: string; emotion: string; action: string; target_object: string | null; fallback_clip: string } {
  const t = userText.toLowerCase();

  if (/(будк|сховай|пряч|укрит|даx|дах)/.test(t)) {
    return charId === "zhenya"
      ? { reply: "Біжу в будку! Давай за мною, поки промінь не накрив!", emotion: "scared", action: "hide_in_booth", target_object: null, fallback_clip: "hide" }
      : charId === "viktor"
      ? { reply: "Гаразд, в будці безпечніше за апаратуру. Тримаймося там!", emotion: "angry", action: "hide_in_booth", target_object: null, fallback_clip: "hide" }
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
      reply: charId === "yaroslav" ? "Гляну на вертолётний майданчик... але ти за мною!" : charId === "zhenya" ? "Ходімо до передавача, я поруч!" : "На відкритому даху? Без мене.",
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
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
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
    const audioBase64 = typeof body.audio_base64 === "string" && body.audio_base64.length < 3_000_000 ? body.audio_base64 : null;
    const audioMime = typeof body.audio_mime === "string" ? body.audio_mime : "audio/webm";
    const preferred: CharacterId =
      body.preferred_character === "viktor" || body.preferred_character === "yaroslav"
        ? body.preferred_character
        : "zhenya";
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
        .limit(8);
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
    };

    if (geminiKey && (userText.length > 0 || audioBase64)) {
      const parts: Array<Record<string, unknown>> = [
        {
          text: `${SYSTEM_PROMPTS[targetChar]}
Контекст сцени: ${JSON.stringify(worldContext)}
Попередній діалог:
${historyText || "(початок розмови)"}

Допустимі значення action: ${VALID_ACTIONS.join(", ")}.
Допустимі значення emotion: neutral, warm, happy, scared, angry, surprised, suspicious.
Допустимі fallback_clip: greet, ufo_appear, ufo_scan, hide, freeze_laugh, rewind_wow, dodge, water_splash, glass_break, flare, argue_viktor, agree_help, equipment, refuse, argue_player, follow_ok, car_worry, flashlight, bring_item, scout.

Поверни ВИКЛЮЧНО валідний JSON:
{"target_character":"zhenya|viktor|yaroslav","reply":"українською мовою","emotion":"...","action":"...","target_object":"string|null","fallback_clip":"..."}

Репліка гравця (може бути українською, російською або суржиком — але твоя відповідь ЗАВЖДИ природною українською!): ${userText || "(аудіозапис нижче)"}`,
        },
      ];

      if (audioBase64) {
        parts.push({ inlineData: { mimeType: audioMime, data: audioBase64 } });
      }

      const gemRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts }],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.72,
              maxOutputTokens: 280,
            },
          }),
        },
      );

      if (!gemRes.ok) {
        const fb = localFallbackReply(targetChar, userText);
        result = { ...fb, target_character: targetChar, mode: "local_fallback" };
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
            reply: typeof parsed.reply === "string" && parsed.reply.trim() ? parsed.reply.trim() : localFallbackReply(resolvedChar, userText).reply,
            emotion: typeof parsed.emotion === "string" ? parsed.emotion : "neutral",
            action: safeAction,
            target_object: typeof parsed.target_object === "string" ? parsed.target_object : null,
            fallback_clip: typeof parsed.fallback_clip === "string" ? parsed.fallback_clip : "greet",
            mode: "gemini",
          };
        } catch {
          const fb = localFallbackReply(targetChar, userText);
          result = { ...fb, target_character: targetChar, mode: "local_fallback" };
        }
      }
    } else {
      const fb = localFallbackReply(targetChar, userText);
      result = { ...fb, target_character: targetChar, mode: "local_fallback" };
    }

    // Persist turn in npc_memory
    if (db) {
      await db.from("npc_memory").insert([
        {
          session_id: sessionId,
          character_id: result.target_character,
          role: "player",
          content: userText || "[Голосове повідомлення]",
        },
        {
          session_id: sessionId,
          character_id: result.target_character,
          role: "npc",
          content: result.reply,
          emotion: result.emotion,
          action: result.action,
        },
      ]);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        ...result,
        audio_base64: null,
        needs_gemini_key: !geminiKey,
      }),
      {
        status: 200,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Server error" }),
      {
        status: 500,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      },
    );
  }
});
