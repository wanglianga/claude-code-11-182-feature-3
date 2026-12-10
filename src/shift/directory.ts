/**
 * 登录页展示的演示账号目录（与 server/shift-domain.mjs 种子保持一致）。
 * 两条驾驶人记录同名“张伟”，必须用工号 / 账号区分；密码为前端演示鉴权，
 * 真实校验在 /api/shift/driver-login 与 /desk-login 服务端完成。
 */
export interface DemoDriverAccount {
  id: string;
  username: string;
  password: string;
  name: string;
  badge: string;
  phoneMask: string;
  team: string;
  note: string;
}

export const DEMO_DRIVERS: DemoDriverAccount[] = [
  {
    id: 'DRV-ZW1',
    username: 'zhang.wei1',
    password: 'zw123456',
    name: '张伟',
    badge: 'ZW-0101',
    phoneMask: '138****1001',
    team: '轮班一组 · 早班（S1 前段）',
    note: '同名记录①：第 1 时段，已结束，需补迟到交还确认',
  },
  {
    id: 'DRV-ZW2',
    username: 'zhang.wei2',
    password: 'zw123456',
    name: '张伟',
    badge: 'ZW-0202',
    phoneMask: '139****2002',
    team: '轮班二组 · 中班（S2 现任）',
    note: '同名记录②：第 2 时段现任司机，可查看/复制/打印本人说明',
  },
  {
    id: 'DRV-LN',
    username: 'li.na',
    password: 'ln123456',
    name: '李娜',
    badge: 'LN-0303',
    phoneMask: '137****3003',
    team: '轮班三组 · 晚班（S3 后续）',
    note: '第 3 时段后续司机：经历撤回 → 等待重新交付 → 新内容',
  },
];

export const DEMO_DESK = {
  username: 'desk01',
  password: 'desk1234',
  name: '周敏',
  badge: 'DESK-001',
  title: '取还车台员',
};
