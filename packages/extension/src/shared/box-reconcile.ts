// 盒子与云端对账

/** 对账的输入。三个数组都是**盒名**（不是盒子对象）。 */
export interface BoxReconcileInput {
  remembered: readonly string[];
  fromAccounts: readonly string[];
  cloudNames: readonly string[];
  /** 云端默认盒名（未归盒账号的归宿）。 */
  defaultBox: string;
}

export interface BoxReconcileResult {
  boxes: string[];
  /** 被剪掉的盒名（供调用点记账/日志；空数组表示没变）。 */
  dropped: string[];
  changed: boolean;
}

export function reconcileBoxes(input: BoxReconcileInput): BoxReconcileResult {
  const remembered = input.remembered.filter(Boolean);
  const fromAccounts = input.fromAccounts.filter(Boolean);
  const cloudNames = input.cloudNames.filter(Boolean);
  const def = (input.defaultBox || '').trim();

  const keepRemembered = cloudNames.length === 0
    ? remembered
    : remembered.filter((b) => cloudNames.includes(b) || fromAccounts.includes(b));

  const dropped = remembered.filter((b) => !keepRemembered.includes(b));
  const boxes = [...new Set([
    ...(def ? [def] : []),
    ...keepRemembered.filter((b) => b !== def),
    ...fromAccounts.filter((b) => b !== def),
    ...cloudNames.filter((b) => b !== def),
  ])];

  const before = new Set([
    ...(def ? [def] : []),
    ...remembered.filter((b) => b !== def),
    ...fromAccounts.filter((b) => b !== def),
  ]);
  const changed = dropped.length > 0 || boxes.length !== before.size || boxes.some((b) => !before.has(b));

  return { boxes, dropped, changed };
}
