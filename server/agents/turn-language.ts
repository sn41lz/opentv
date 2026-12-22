import { parseUiLocale, type UiLocale } from '../../shared/ui-preferences.ts';

export type TurnLocale = Exclude<UiLocale, 'system'>;

import english from './turn-summary.en-US.json' with { type: 'json' };
import japanese from './turn-summary.ja-JP.json' with { type: 'json' };
import korean from './turn-summary.ko-KR.json' with { type: 'json' };
import chinese from './turn-summary.zh-CN.json' with { type: 'json' };

const translations = { 'zh-CN': chinese, 'en-US': english, 'ja-JP': japanese, 'ko-KR': korean };
const names = { 'zh-CN': 'Chinese', 'ja-JP': 'Japanese', 'ko-KR': 'Korean', 'en-US': 'English' };

export function concreteLocale(value: unknown) {
  const locale = parseUiLocale(value);
  return locale === 'system' ? undefined : locale;
}

export function turnLanguage(query: string, fallback: TurnLocale) {
  const text = query.replace(/https?:\/\/\S+|```[\s\S]*?```|`[^`]*`|"[^"]*"|“[^”]*”|「[^」]*」|@\S+/gu, ' ');
  const requested = text.match(/(?:reply|respond|answer|write|summarize|use)\s+(?:in\s+)?(english|chinese|japanese|korean)\b|(?:用|以|使用)(英语|英文|中文|汉语|日语|日文|韩语|韩文)|(?:英語|日本語|中国語|韓国語)で|(?:영어|한국어|중국어|일본어)로/iu)?.[0];
  const locale = requested ? explicitLanguage(requested) : detectLanguage(text, fallback);
  const instruction = [
    'Output language: honor an explicit language request first, otherwise follow the language of the current user_query alone.',
    `If unclear (only a link, model name or attachment), use ${names[fallback]} (${fallback}). Likely output language: ${names[locale]} (${locale}).`,
    'Ignore the language of examples, history, tool results and source material. Use the output language consistently for replies, update_plan steps, progress, confirmations, choice card labels, errors, final summaries and newly authored content including canvas names, node titles, storyboards and descriptions.',
    'Preserve user-supplied scripts, dialogue and prompts verbatim unless explicitly asked to translate them. Keep tool names, schema keys, IDs and model names unchanged.',
  ].join(' ');
  return { locale, instruction, copy: translations[locale] };
}

function explicitLanguage(request: string): TurnLocale {
  if (/english|英|영어/i.test(request)) return 'en-US';
  if (/japanese|日|일본어/i.test(request)) return 'ja-JP';
  if (/korean|韩|韓|한국어/i.test(request)) return 'ko-KR';
  return 'zh-CN';
}

function detectLanguage(text: string, fallback: TurnLocale): TurnLocale {
  if (/\p{Script=Hangul}/u.test(text)) return 'ko-KR';
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja-JP';
  if (/\p{Script=Han}/u.test(text)) return 'zh-CN';
  if (/\b(?:create|build|make|generate|please|plan|show|help|write|continue|summarize|explain|what|how|can|give|draw|describe|design|list|edit|add|run|translate)\b/i.test(text)) return 'en-US';
  return fallback;
}
