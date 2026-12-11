// 平台管理端深链拼装

import type {
  DebugLifecycleRef,
  DebugMenuRef,
  DebugObjectRef,
  DebugTarget,
  DebugViewRef,
} from './messages';

// 对象配置页地址
export function objectConfigUrl(origin: string, objectId: string): string {
  return `${origin}/admin/config/basic-objects/edit/base?id=${encodeURIComponent(objectId)}&__edit=2`;
}

// 生命周期详情页地址
export function lifecycleConfigUrl(origin: string, lifecycleId: string): string {
  return `${origin}/admin/config/lifecycle/${encodeURIComponent(lifecycleId)}?__edit=2`;
}

// 列表布局列表页地址
export function objectListLayoutUrl(origin: string, objectId: string): string {
  return `${origin}/admin/config/basic-objects/edit/list-layout?id=${encodeURIComponent(objectId)}`;
}

// 表单布局列表页地址
export function objectFormLayoutUrl(origin: string, objectId: string): string {
  return `${origin}/admin/config/form-layout/list?bid=${encodeURIComponent(objectId)}`;
}

// 对象关系配置页地址
export function objectRelationUrl(origin: string, objectId: string): string {
  return `${origin}/admin/config/basic-objects/edit/relation?id=${encodeURIComponent(objectId)}`;
}

// 工作流列表页地址
export function workflowListUrl(origin: string): string {
  return `${origin}/admin/config/workflow`;
}

// 工作流编辑器地址
export function workflowEditUrl(origin: string, configId: string): string {
  return `${origin}/admin/config/workflow/edit?__edit=2&id=${encodeURIComponent(configId)}`;
}

// 视图设置（表格视图）编辑页地址
export function viewManagementUrl(origin: string, viewId: string): string {
  return `${origin}/admin/config/view-management/edit?id=${encodeURIComponent(viewId)}&__edit=2`;
}

// 菜单管理页地址。
// ★ 菜单的「设置」是「点中树节点 → 右侧出详情」的纯前端状态，平台没有可深链的地址
//   （地址栏全程停在 `menu-mgmt?__edit=2`）。所以把目标放在 **hash** 里带过去：
//   平台不读 hash，`content/menu-locator.ts` 读它并在页面里逐级展开、点中那一行。
export function menuManagementUrl(
  origin: string,
  locate?: { names: readonly string[]; code?: string },
): string {
  const base = `${origin}/admin/config/menu-mgmt?__edit=2`;
  if (!locate || locate.names.length === 0) return base;
  const payload = encodeURIComponent(
    JSON.stringify({ names: [...locate.names], code: locate.code ?? '' }),
  );
  return `${base}#akso-menu=${payload}`;
}

// 组装调试候选矩阵
export function buildDebugTargets(
  origin: string,
  object: DebugObjectRef,
  lifecycle: DebugLifecycleRef | null,
  extra: readonly DebugTarget[] = [],
  menus: readonly DebugMenuRef[] = [],
  view: DebugViewRef | null = null,
  menu: DebugMenuRef | null = null,
): DebugTarget[] {
  const targets: DebugTarget[] = [
    {
      kind: 'object',
      title: '对象配置',
      subtitle: '基础信息 / 字段',
      hint: '对象配置 · 基础信息 / 字段 / 布局',
      href: objectConfigUrl(origin, object.id),
      accent: '#1e6fff',
    },
    {
      kind: 'listLayout',
      title: '列表布局',
      subtitle: '列表页 / 列配置',
      hint: '该对象的列表布局（列表页字段、列宽、筛选项）',
      href: objectListLayoutUrl(origin, object.id),
      accent: '#0ea5e9',
    },
    view
      ? {
          kind: 'view',
          title: '视图设置',
          subtitle: view.name || (view.bound ? '该菜单的视图' : '对象默认视图'),
          hint:
            view.source === 'page'
              ? `当前页面正在使用的表格视图${view.name ? `「${view.name}」` : ''}（视图设置）`
              : view.bound
                ? `当前菜单绑定的表格视图${view.name ? `「${view.name}」` : ''}（视图设置）`
                : `没取到页面/菜单的视图；点开视图列表，按对象筛选后再进`,
          href: viewManagementUrl(origin, view.id),
          accent: '#e11d48',
        }
      : {
          kind: 'view',
          title: '视图设置',
          subtitle: '按对象查找',
          hint: '没解析到该菜单的表格视图 id；点开视图列表，按对象筛选后编辑',
          href: `${origin}/admin/config/view-management`,
          accent: '#e11d48',
        },
    {
      kind: 'formLayout',
      title: '表单布局',
      subtitle: '表单页 / 字段',
      hint: '该对象的表单布局（详情页字段、分组、只读规则）',
      href: objectFormLayoutUrl(origin, object.id),
      accent: '#06b6d4',
    },
    {
      kind: 'relation',
      title: '对象关系',
      subtitle: '父子 / 引用关系',
      hint: '该对象的关系定义（父子关系、引用关系、级联规则）',
      href: objectRelationUrl(origin, object.id),
      accent: '#8b5cf6',
    },
    {
      kind: 'lifecycle',
      title: '对象生命周期',
      subtitle: lifecycle ? '状态与流转' : '未启用',
      hint: lifecycle ? '对象生命周期 · 状态、阶段与流转配置' : '该对象未启用生命周期',
      href: lifecycle ? lifecycleConfigUrl(origin, lifecycle.id) : null,
      accent: '#16a34a',
      disabledReason: lifecycle ? undefined : '该对象未启用生命周期',
    },
    {
      kind: 'workflow',
      title: '工作流',
      subtitle: '该对象上启用的',
      hint: '点开后直接列该对象上启用的工作流（不落平台列表页）；列表页兜底仍可打开',
      href: workflowListUrl(origin),
      accent: '#7c3aed',
      subview: 'workflows',
    },
  ];

  if (menus.length > 0) {
    const many = menus.length > 1;
    targets.push({
      kind: 'menu',
      title: '业务菜单',
      subtitle: many ? `${menus.length} 个入口` : '回业务页面',
      hint: many ? '该对象挂在多个菜单下，点开选一个' : `回业务菜单：${menus[0].name}`,
      href: many ? null : `${origin}${menus[0].path}`,
      accent: '#0f766e',
      subview: many ? 'menus' : undefined,
    });
  }

  // 菜单设置：只有知道「当前是哪个菜单」（mid）时才给入口 —— 管理端页面没有 mid，
  // 不猜任何一个菜单，宁可整格不出现（规则同 #65：取不到宁可不给）。
  if (menu) {
    const names =
      menu.parentNames && menu.parentNames.length > 0 ? menu.parentNames : [menu.name];
    targets.push({
      kind: 'menuSettings',
      title: '菜单设置',
      subtitle: menu.name,
      hint: `打开菜单管理后自动展开并选中「${names.join(' › ')}」${
        menu.code ? `（Code ${menu.code}）` : ''
      }`,
      href: menuManagementUrl(origin, { names, code: menu.code }),
      accent: '#0d9488',
    });
  }

  return [...targets, ...extra];
}
