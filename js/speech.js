/**
 * 英/美双口音语音朗读引擎：
 * - 支持「纯离线语音优先」模式（断网或 file:// 双击零等待、零外网请求）
 * - 联网增强模式下优先播放在线清晰词典语音，失败自动无感降级到浏览器 Web Speech API
 */

let currentAudio = null;
let voicesCache = [];
let speakToken = 0;

function loadVoices() {
  if (!('speechSynthesis' in window)) return [];
  voicesCache = window.speechSynthesis.getVoices() || [];
  return voicesCache;
}

if ('speechSynthesis' in window) {
  loadVoices();
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

export function stopSpeaking() {
  speakToken++;
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.src = '';
    } catch (_) {}
    currentAudio = null;
  }
  if ('speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch (_) {}
  }
}

function speakWithWebSpeech(text, { accent = 'us', rate = 1.0 } = {}) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) {
      resolve(false);
      return;
    }
    const voices = voicesCache.length ? voicesCache : loadVoices();
    const targetLang = accent === 'uk' ? 'en-GB' : 'en-US';
    const preferred =
      voices.find((v) => v.lang === targetLang && /natural|neural|google|samantha|daniel|aria|libby/i.test(v.name)) ||
      voices.find((v) => v.lang === targetLang) ||
      voices.find((v) => v.lang && v.lang.startsWith('en'));

    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = targetLang;
    utter.rate = rate;
    if (preferred) utter.voice = preferred;
    utter.onend = () => resolve(true);
    utter.onerror = () => resolve(false);
    window.speechSynthesis.speak(utter);
  });
}

function speakWithOnlineAudio(text, { accent = 'us', rate = 1.0 } = {}) {
  return new Promise((resolve, reject) => {
    const type = accent === 'uk' ? 1 : 2;
    const url = `https://dict.youdao.com/dictvoice?audio=${encodeURIComponent(text)}&type=${type}`;
    const audio = new Audio();
    currentAudio = audio;
    audio.preload = 'auto';
    audio.playbackRate = rate;

    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error('audio timeout'));
      }
    }, 2400);

    audio.onplaying = () => clearTimeout(timer);
    audio.onended = () => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        resolve(true);
      }
    };
    audio.onerror = () => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(new Error('audio failed'));
      }
    };

    audio.src = url;
    audio.play().catch((err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

export async function speakText(text, options = {}) {
  const clean = String(text || '').trim();
  if (!clean) return false;
  stopSpeaking();
  const myToken = speakToken;

  const opts = {
    accent: options.accent === 'uk' ? 'uk' : 'us',
    rate: Number(options.rate) || 1.0,
    offlineOnly: Boolean(options.offlineOnly),
  };

  const canUseOnline = !opts.offlineOnly && navigator.onLine && clean.length <= 180;
  if (canUseOnline) {
    try {
      const ok = await speakWithOnlineAudio(clean, opts);
      return myToken === speakToken ? ok : false;
    } catch (_) {
      if (myToken !== speakToken) return false;
      return await speakWithWebSpeech(clean, opts);
    }
  }
  return await speakWithWebSpeech(clean, opts);
}
