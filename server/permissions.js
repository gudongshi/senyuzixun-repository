/**
 * v20.25.0 权限加固中间件
 *
 * 依赖 authMiddleware 已将 JWT payload 解析到 req.user
 * （登录签发与 /api/dingtalk/me 刷新均包含 role + 全部 can_* 字段）。
 */

function requirePermission(permission) {
  return (req, res, next) => {
    const user = req.user;
    if (!user) return res.status(401).json({ success: false, error: '未登录' });
    // super_admin / sys_admin 全局通
    if (user.role === 'super_admin' || user.role === 'sys_admin') return next();
    if (permission && user[permission] === true) return next();
    return res.status(403).json({ success: false, error: '无权限访问此资源' });
  };
}

/** 无明确 can_* 字段的业务模块：任何非 guest 角色可访问 */
function requireNonGuest(req, res, next) {
  const user = req.user;
  if (!user) return res.status(401).json({ success: false, error: '未登录' });
  if (user.role && user.role !== 'guest') return next();
  return res.status(403).json({ success: false, error: '无权限访问此资源' });
}

/** 仅超级管理员可访问 */
function requireSuperAdmin(req, res, next) {
  const user = req.user;
  if (!user) return res.status(401).json({ success: false, error: '未登录' });
  if (user.role !== 'super_admin') {
    return res.status(403).json({ success: false, error: '仅超级管理员可访问' });
  }
  return next();
}

module.exports = { requirePermission, requireNonGuest, requireSuperAdmin };
