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

// 用云端名单剪本地多余盒名
export function reconcileBoxes(input: BoxReconcileInput): BoxReconcileResult {
  const remembered = input.remembered.filter(Boolean);
  const fromAccounts = input.fromAccounts.filter(Boolean);
  const cloudNames = input.cloudNames.filter(Boolean);
  const def = (input.defaultBox || '').trim();

  // 云端无答复就不动名单
  const keepRemembered = cloudNames.length === 0
    ? remembered
    : remembered.filter((b) => cloudNames.includes(b) || fromAccounts.includes(b));

  const dropped = remembered.filter((b) => !keepRemembered.includes(b));
  // 并入云端空盒与默认盒
  const boxes = [...new Set([
    ...(def ? [def] : []),
    ...keepRemembered.filter((b) => b !== def),
    ...fromAccounts.filter((b) => b !== def),
    ...cloudNames.filter((b) => b !== def),
  ])];

  // 记录改动前盒名集合
  const before = new Set([
    ...(def ? [def] : []),
    ...remembered.filter((b) => b !== def),
    ...fromAccounts.filter((b) => b !== def),
  ]);
  const changed = dropped.length > 0 || boxes.length !== before.size || boxes.some((b) => !before.has(b));

  return { boxes, dropped, changed };
}
