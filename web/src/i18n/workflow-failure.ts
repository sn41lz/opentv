import type { Locale } from './locale.ts';

const summary: Record<Locale, (failed: string, skipped: string) => string> = {
  'zh-CN': (failed, skipped) => `${failed} 个节点失败，跳过 ${skipped} 个依赖节点。请重试 `,
  'en-US': (failed, skipped) =>
    `${failed} ${failed === '1' ? 'node' : 'nodes'} failed. ${skipped} dependent ${skipped === '1' ? 'node' : 'nodes'} skipped. Retry `,
  'ja-JP': (failed, skipped) => `${failed} 個のノードが失敗し、依存する ${skipped} 個のノードをスキップしました。再試行してください：`,
  'ko-KR': (failed, skipped) => `노드 ${failed}개가 실패하여 종속 노드 ${skipped}개를 건너뛰었습니다. 다시 시도하세요: `,
};

// Persisted workflow failures have a server-generated prefix followed by a user-defined node label.
export function localizeWorkflowSummary(message: string, locale: Locale) {
  return message.replace(/^(\d+) 个节点失败，跳过 (\d+) 个依赖节点。请重试 /,
    (_, failed, skipped) => summary[locale](failed, skipped));
}

export const recoveryCopy = {
  'zh-CN': {
    input: '缺少输入 · 补全输入', balance: '余额不足 · 请充值', login: '登录已过期 · 重新登录',
    network: '网络异常或超时 · 请重试', policy: '未通过内容审核 · 换图或修改提示词', provider: '供应商报错 · 稍后重试',
    order: '可能已扣费 · 先核对原订单', skipped: '上游失败，已跳过', query: '查询原订单',
    retry: '只重跑失败及跳过的节点', close: '关闭', locate: '定位到节点',
  },
  'en-US': {
    input: 'Missing input · Add input', balance: 'Insufficient balance · Top up', login: 'Session expired · Sign in again',
    network: 'Network error or timeout · Retry', policy: 'Content blocked · Replace image or edit prompt', provider: 'Provider error · Retry later',
    order: 'Possible charge · Check original order first', skipped: 'Skipped after upstream failure', query: 'Check original order',
    retry: 'Retry failed and skipped nodes only', close: 'Dismiss', locate: 'Locate node',
  },
  'ja-JP': {
    input: '入力不足 · 入力を追加', balance: '残高不足 · チャージしてください', login: 'セッション切れ · 再ログイン',
    network: '通信エラーまたはタイムアウト · 再試行', policy: '審査で拒否 · 画像を変更するかプロンプトを修正', provider: 'プロバイダーエラー · 後で再試行',
    order: '課金の可能性あり · 元の注文を先に確認', skipped: '上流の失敗によりスキップ', query: '元の注文を確認',
    retry: '失敗・スキップしたノードのみ再実行', close: '閉じる', locate: 'ノードを表示',
  },
  'ko-KR': {
    input: '입력 누락 · 입력 추가', balance: '잔액 부족 · 충전하세요', login: '세션 만료 · 다시 로그인',
    network: '네트워크 오류 또는 시간 초과 · 다시 시도', policy: '콘텐츠 심사 거부 · 이미지 교체 또는 프롬프트 수정', provider: '공급자 오류 · 나중에 다시 시도',
    order: '요금이 청구되었을 수 있습니다 · 기존 주문 먼저 확인', skipped: '상위 노드 실패로 건너뜀', query: '기존 주문 확인',
    retry: '실패하거나 건너뛴 노드만 다시 실행', close: '닫기', locate: '노드로 이동',
  },
};
