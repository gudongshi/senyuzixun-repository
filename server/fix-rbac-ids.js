// ═══════════════════════════════════════════════════════════════
//  fix-rbac-ids.js — 修复 sys_users.user_id
//
//  背景:
//    1. migrate-rbac-data.js 从 CSV 导入时，user_id 存的是数字工号
//       (如 0560546843796434)
//    2. 钉钉 API 返回的 userId 是字母码 (如 5eRziSvnyawMkzwENF8byKQiEiE)
//    3. 导致 /api/dingtalk/login 查询 sys_users 时码对不上，全员 403
//
//  方案:
//    从旧白名单数组（以前硬编码在 server/index.js）中提取
//    字母码→名字的映射，按名字匹配更新 sys_users.user_id
//
//  用法: node server/fix-rbac-ids.js
// ═══════════════════════════════════════════════════════════════
const path = require('path');
const dotenv = require('dotenv');
const { createClient } = require('@supabase/supabase-js');

// ── 加载 .env ──
const envPath = path.join(__dirname, '.env');
const envResult = dotenv.config({ path: envPath });
if (envResult.error) {
  console.error('❌ 加载 .env 失败:', envResult.error.message);
  process.exit(1);
}
console.log('✅ .env 加载成功');

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY;
if (!supabaseUrl || !supabaseKey) {
  console.error('❌ 缺少 SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
const supabase = createClient(supabaseUrl, supabaseKey);
console.log(`✅ Supabase 已连接 (key=${supabaseKey.slice(0, 12)}...)`);

// ═══════════════════════════════════════════════════════════════
// 从旧白名单数组解析出的「名字 → 钉钉字母码」映射
// (来源: server/index.js 已删除的 ALLOWED_USERS_DASHBOARD
//        和 ALLOWED_USERS_MANAGER 数组)
//
// 注: 这些码是钉钉 userId, 不是 openId 或 unionId
// ═══════════════════════════════════════════════════════════════

// 大屏白名单(高管) — 优先使用这些码（更可能是主账号）
const DASHBOARD_CODES = {
  '赵莘':     'RWATGRZfsEJGwSILSZyXvwiEiE',
  '尹萍（企业）': 'ckkeeeBa4sBOISXHkd9QZAiEiE',
  '何朝辉（企业）': 'zAjffiPGiPGnP1rbsiiCNfysQiEiE',
  '徐钢':     'JiPii1oD0VBcPc3eo4Nn3VPAiEiE',
  '张劲':     'JiPii1oD0VBcNGwSILSZyXvwiEiE',
  '张国尚（企业）': 'FiiV6vwpt7us9WKiPgSvKqFwiEiE',
};

// 全员白名单(从钉钉导出) — 补充大屏白名单中不包含的人
const MANAGER_CODES = {
  '白军':       'uvaPFiPc6fXH6MeZDvPsMIgiEiE',
  '鲍春华':     'npOPf6usnI4SWiiJ0tFvFuwiEiE',
  '陈正堃':     '0XG2ngyoQBBM6nk6iSyvqawiEiE',
  '迟艳飞':     'qTjWxJbiSKWnWIYyVs0VxfAiEiE',
  '迟艳飞（企业）': 'kZF3CY3fmkwxe08v33pBHwiEiE',
  '崔强':       'FdzDLUiSbEVcdHhtlRXA8HwiEiE',
  '戴杰':       'BA9vaG6IYIpND4Z4VPoNOwiEiE',
  '单提升':     'pekOAYpPiPGJ3wJt7IFZULgiEiE',
  '单提升（企业）': '9iiOwxRNVCPZXOQ846pcyiiAiEiE',
  '德海龙':     '6Xu5RVboeiSuiioJ6rKuU0gAiEiE',
  '德海龙（企业）': 'ziSZ5NPK6h1IlGCB8F2bvnwiEiE',
  '翟明健':     'OhPGIQnKEiSeOp2m7HQCtVwiEiE',
  '段毅':       'ygiiHI8svliitXOQ846pcyiiAiEiE',
  '冯日芳':     'jDSgkvftWlSChGon0dA5sQiEiE',
  '冯日芳（企业）': 'q1pdkLRyfpYXyuOzsCpQmgiEiE',
  '高':         'T4T4yFjVIUOhPVUwJGxx5AiEiE',
  '高超':       'BxP6ZofiPalcSWiiJ0tFvFuwiEiE',
  '高超（企业）': '5Vzt7kZ9CXYXksMiS6B9cTAiEiE',
  '高恩龙':     'zuMYSuSiP79cSWiiJ0tFvFuwiEiE',
  '高扬':       'ii1Evjk3ehEY8l1dZPr5GwAiEiE',
  '高扬（企业）': '4hWLBYOgPt1JtwltXSdq2giEiE',
  '高宇':       'RYV9mkESJdwkTVGxl0ZhcgiEiE',
  '高郁':       'KbdnemAIwTOiioJ6rKuU0gAiEiE',
  '高郁（企业）': 'PFNnZ6FtiP5iSXiifdeEiiK1KwiEiE',
  '谷思宇':     'es3buNc66iPJ8GY8OkNaCIQiEiE',
  '谷思宇（企业）': 'IkAGYno0824XyuOzsCpQmgiEiE',
  '郭浩磊':     'dLVZMKiizii62bQiibV83gREwiEiE',
  '郭珈含':     '5HwaY1Fodt7zBXxLUJzJiPgiEiE',
  '韩丽娟':     'GSiSpIb6EOZ88F4snnbeS6wiEiE',
  '韩旭':       '4ECgyYDvTsdDwliPguXH2IQiEiE',
  '何朝辉':     'zfhAt8RCl6iPiioJ6rKuU0gAiEiE',
  '何朝辉（企业）': 'z4WlCckQI6rIyzzZRNQZQwiEiE',
  '贺翰林':     '561L5I2vUiiWOp2m7HQCtVwiEiE',
  '贺立群':     '9bUTZaIQPS08l1dZPr5GwAiEiE',
  '侯维泽':     'BHDbnwL5zyCiioJ6rKuU0gAiEiE',
  '胡文志':     'IHpkfLo4QlY8l1dZPr5GwAiEiE',
  '胡文志（企业）': 'jsl0yKiiajgcwyXMn3abcIQiEiE',
  '黄雅璇':     'BLHIPDT19krzBXxLUJzJiPgiEiE',
  '黄煜':       'gRCkXa6d951M6nk6iSyvqawiEiE',
  '霍俊山':     'C4ZaSQCs7z7iPxdVltyGIlAiEiE',
  '霍俊山（企业）': 'NFQvhiigwV6UlGCB8F2bvnwiEiE',
  '季书文':     'I4EUKAzLiPA8kzwENF8byKQiEiE',
  '季书文（企业）': 'nxJ8ezLNViSZ9n0aXA5mDIwiEiE',
  '蒋子超':     '7iS8tCJqPGMkSWiiJ0tFvFuwiEiE',
  '蒋子超（企业）': 'kKeciPnbgftRR67PfthiPwWAiEiE',
  '金丽颖':     'ii0Oeg1fA3gEkTVGxl0ZhcgiEiE',
  '靳春':       '25ouNEze6zOiioJ6rKuU0gAiEiE',
  '靳春（企业）': 'bZveGUydNPaJh9Caii5gZeQiEiE',
  '康丽莹':     'jc4pIsS8b7CiioJ6rKuU0gAiEiE',
  '寇婷':       'dUf4tB4PiPzp8GY8OkNaCIQiEiE',
  '寇婷（企业）': 'UHaDx2pIPDpXDm0N9FiSL5wiEiE',
  '李洪波':     'MJLQraIxDmokzwENF8byKQiEiE',
  '李慧婷':     'blMcNOgxG6YSWiiJ0tFvFuwiEiE',
  '李沛泽':     'xiSuMvQ43c49Qgfpse78zhwiEiE',
  '李诗尧':     '9oWolKiS1PBESWiiJ0tFvFuwiEiE',
  '李诗尧（企业）': 'BAUDmbaQJuKBAiiba5RDjNgiEiE',
  '李伟光':     'RHXaD0tvua98GY8OkNaCIQiEiE',
  '李伟光（企业）': 'g6N1szqXdMFSafbFfs5gzQiEiE',
  '李晓曼':     'AfiPQhNxw7LHWIYyVs0VxfAiEiE',
  '李鑫':       'tUT80HkkcF2iioJ6rKuU0gAiEiE',
  '李亚强':     'lWgeMHmjANTzBXxLUJzJiPgiEiE',
  '李轶男':     'fm0SLHE8tMX5iSNLmeiPOQkQiEiE',
  '李轶男（企业）': 'iSzKAKKcKiiLX16MOmmrZ4cwiEiE',
  '廉毅':       'ELctmYiSgNQBJ9K9QNv4LYwiEiE',
  '梁辉':       'yrD5InCA1CHWIYyVs0VxfAiEiE',
  '梁慧馨':     'L3Hxk2iSIiSXY8l1dZPr5GwAiEiE',
  '梁慧馨（企业）': 'Bd8khyqEuiPcwyXMn3abcIQiEiE',
  '刘广武':     'hX3ra6iPoR3JttpPiihbttCQiEiE',   // 注: 有 2 个码, 以此为准
  '刘静':       'ii0FxP2HJnMQSWiiJ0tFvFuwiEiE',
  '刘雅文':     'tYdFWh16fPEMiPD7tSNB1gwiEiE',
  '刘艳艳':     'nYNk7mrUKiS5Jzv29XHiSiSBwiEiE',
  '刘艳艳（企业）': 'tpXNiidwmSkfSuuareuuxFAiEiE',
  '刘燕':       'HGx1IydfRben6nyefwRYPQiEiE',
  '刘滢婧':     'WUVpGYPDiPDFJtwltXSdq2giEiE',
  '刘永刚':     'nmFEOPdsnqRM6nk6iSyvqawiEiE',
  '刘永刚（企业）': 'el7KiSUTmuvnecfPzwcEZRAiEiE',
  '罗恩阳':     'OxRafW7l7bY8l1dZPr5GwAiEiE',
  '马洪亮':     'ZE3en7eQgl3u2v4O3ER4FQiEiE',
  '马洪亮（企业）': 'k1gMTiSC5dthQgfpse78zhwiEiE',
  '马菁菁':     'Uc9dcglL1uY8l1dZPr5GwAiEiE',   // 注: 有 2 个码, 以此为准
  '马霞':       'ZL195Gp7iPfQkzwENF8byKQiEiE',
  '马霞（企业）': 'MoanQiPIMO2J9n0aXA5mDIwiEiE',
  '毛同芳':     'K4CC3qWt9aUkzwENF8byKQiEiE',
  '毛同芳（企业）': 'XgTrZ6giigFhJ9K9QNv4LYwiEiE',
  '钱雨慧':     '7U7monhgsP6Op2m7HQCtVwiEiE',
  '秦嘉悦':     'tCHN67bajmEsgjforaEToQiEiE',
  '曲源':       '8DQRRBxhdgd8GY8OkNaCIQiEiE',
  '曲源（企业）': 'UPLsywzrV7Lsh8qthUnkqQiEiE',
  '尚云玲':     'NiPiPjBGdhu3MSWiiJ0tFvFuwiEiE',
  '尚云玲（企业）': '0xG3eLwso0ii8Tt6CreQHnQiEiE',
  '邵俊杰':     'j7z8Q68naazsUCz92oOaSAiEiE',
  '邵俊杰（企业）': 'Rw1pbM2ph0QILxdzpiPF8CQiEiE',
  '佘皓':       'Y3lPXA4VG2M8l1dZPr5GwAiEiE',
  '佘皓（企业）': 'ZGvEjP0BZas8F4snnbeS6wiEiE',
  '宋惠兰':     'D4GiSPiPzHJygkzwENF8byKQiEiE',
  '宋惠兰（企业）': 'pkjiPiSoHviPCkdHhtlRXA8HwiEiE',
  '宋仪凡':     'aRxJ08riiWaEMiPD7tSNB1gwiEiE',
  '宋站镖':     'EVUnv0wq29SOp2m7HQCtVwiEiE',
  '孙贺权':     'xSiSCvXPb0ggkzwENF8byKQiEiE',
  '孙贺权（企业）': 'ZEBN1MZHiP5yvsxz0ssPEoQiEiE',
  '孙静':       'fvIGwXO9LFgMiPD7tSNB1gwiEiE',
  '孙静（企业）': 'aFsM7XH2iPULSuuareuuxFAiEiE',
  '谈政':       'c41XxuAKc54iE',
  '唐建华':     'RHXaD0tvua88l1dZPr5GwAiEiE',
  '唐建华（企业）': 'C6q6amqU1fYlGCB8F2bvnwiEiE',
  '滕颖':       'IeJooztdPwdM6nk6iSyvqawiEiE',
  '滕颖（企业）': 'EUGA3PKzo2ii9iPlnUiS39HTwiEiE',
  '佟立':       'GWQoI9BciiHwkTVGxl0ZhcgiEiE',
  '万方林':     'XA0Ur7wiitdoMiPD7tSNB1gwiEiE',
  '王海涛':     'p9qDsRI3VhPWIYyVs0VxfAiEiE',
  '王津':       'cGOXQFM5aiSc8l1dZPr5GwAiEiE',
  '王津（企业）': 'HhC50iSSrDOiie7PCd6vKlUwiEiE',
  '王娜':       'yGsjwSWbZW2Da8IiSSAbc5wiEiE',
  '王娜（企业）': 'FuZoWS270J9JtwltXSdq2giEiE',
  '王璞':       'LIqiPUxR0mgUkzwENF8byKQiEiE',
  '王嵘':       'qJTgiiiioajWASWiiJ0tFvFuwiEiE',
  '王嵘（企业）': 'VpRTY0v5Z3bILuBuiS0BZygiEiE',
  '王瑞雪':     'iiDViPMyfa2CUSWiiJ0tFvFuwiEiE',
  '王瑞雪（企业）': 'SRdAiPj5jmnRJtwltXSdq2giEiE',
  '王双':       'vS2q5pD1OLESWiiJ0tFvFuwiEiE',
  '王双（企业）': 'tjotD4y8VerOgA4BhvwTgQiEiE',
  '王婷':       'uabYHehcetLWIYyVs0VxfAiEiE',
  '王蔚':       '3yYQiSVySshSOp2m7HQCtVwiEiE',
  '王相乾':     'crtYhSxqM2okTVGxl0ZhcgiEiE',
  '王新':       'iiyiiIAYYsiPAXOgA4BhvwTgQiEiE',
  '王新春':     'GokPXKghpYhM6nk6iSyvqawiEiE',
  '王新春（企业）': 'LrcH6SpyyiPdiSiPhe4p8SuEwiEiE',
  '王旭明':     'Eh28mmiihUCXecfPzwcEZRAiEiE',
  '王瑄':       'p4KIbiSStaY88l1dZPr5GwAiEiE',
  '王瑄（企业）': 'NSkoqDKtiPasvw6iSNxc7FiigiEiE',
  '王燕':       'RuEhr7TAFEwSWiiJ0tFvFuwiEiE',
  '王燕（企业）': 'm6IvDwGonOCDa8IiSSAbc5wiEiE',
  '王振桐':     'ky171OXbpmbWIYyVs0VxfAiEiE',
  '王振桐（企业）': 'IEk6WTOUfBOG94IaPAiiUWAiEiE',
  '王智':       '23nqiSXJqlDyOp2m7HQCtVwiEiE',
  '王智（企业）': '9yg0gnteRiiMS1R5nNNhwogiEiE',
  '卫雁南':     'ZZeA7aDAQg4MiPD7tSNB1gwiEiE',
  '魏刚':       'NANzkEgcfDISWiiJ0tFvFuwiEiE',
  '吴彬':       'wg1WuapN2XUXyuOzsCpQmgiEiE',
  '吴成':       'bhxyK7DSiPY8kTVGxl0ZhcgiEiE',
  '吴旭梁':     'O3klEvMMBnpiSiPhe4p8SuEwiEiE',
  '夏立志':     'giSxiPQQXB5VgiE',
  '谢公省':     'jnLGiPJxkeWDn6MhcXZ5gDAiEiE',
  '徐钢':       '5eRziSvnyawMkzwENF8byKQiEiE',   // 企业号（DASHBOARD 有另一个码 JiPii..., 此脚本优先用 DASHBOARD 的）
  '徐钢（企业）': '7LCWNdwUusZND4Z4VPoNOwiEiE',
  '徐国颖':     'GEr0YJjp28BM6nk6iSyvqawiEiE',   // 注: 有 2 个码, 以此为准
  '徐森':       'ffOiiF0M1PqvWIYyVs0VxfAiEiE',
  '徐兆龙':     'ZQiPYcFJrii00SWiiJ0tFvFuwiEiE',
  '许哲':       'iiiP0v2WH7LZ0SWiiJ0tFvFuwiEiE',
  '杨玢':       'zu6X4gksPUfWIYyVs0VxfAiEiE',
  '杨玢（企业）': 'IkQBEoeCaUU2ukz4hiSeCDAiEiE',
  '杨迦男':     'Of9h2wEBLebzBXxLUJzJiPgiEiE',
  '杨树敏':     'Em5Lol7GiiBJ8GY8OkNaCIQiEiE',
  '杨婷':       'iiRsXUHmE7CWiioJ6rKuU0gAiEiE',
  '杨婷（企业）': 'SIeS2Vf2IwwOKjqbGXcCwAiEiE',
  '杨宇莆':     'Ph713fuMMNQkTVGxl0ZhcgiEiE',
  '杨玉竹':     '7Q13YrHv9DckTVGxl0ZhcgiEiE',
  '尹萍':       'mHmDoiivW7FqiioJ6rKuU0gAiEiE',
  '尹萍（企业）': '6R9lRtuESHFSafbFfs5gzQiEiE',
  '于德婧':     'zDiit4qRn5NgSWiiJ0tFvFuwiEiE',
  '于冬建':     'ZL5e1ElHSIz5iSNLmeiPOQkQiEiE',
  '于冬建（企业）': 'PtdUAr6btHcS1R5nNNhwogiEiE',
  '云康利':     'G2CUPtiiASNskzwENF8byKQiEiE',   // 黑名单人员，但码仍需更新
  '云雯':       'WNiP3u8UmNsWiioJ6rKuU0gAiEiE',
  '云雯（企业）': 'cZ7U1N5KtX8e3a9f46OXxwiEiE',
  '张炳文':     'anZrK3uHiiW4iE',
  '张冬莹':     '8BrbiS69A7RV8GY8OkNaCIQiEiE',
  '张芳':       'RNaKKO87W34kTVGxl0ZhcgiEiE',
  '张芳（企业）': 'gVs4DxTYxyEe3a9f46OXxwiEiE',
  '张国尚':     'GVbhL8Itc8aiioJ6rKuU0gAiEiE',   // 个人号
  '张国尚（企业）': '2rIFIadiiy6f9ILE51KDKHgiEiE',
  '张劲':       '5eRziSvnyawPWIYyVs0VxfAiEiE',
  '张劲（企业）': 'wvwRxC3l7XwnTvRJLmjzXwiEiE',
  '张静波':     'nOFcii8d3wspM6nk6iSyvqawiEiE',
  '张亮':       'xrYcJNEaq3xttpPiihbttCQiEiE',
  '张亮（企业）': 'ja4wO3x8sXbILuBuiS0BZygiEiE',
  '张萌':       '4eTtd2UDyvIMiPD7tSNB1gwiEiE',
  '张明弟':     'wdv92MiPXycYlGCB8F2bvnwiEiE',
  '张培垚':     'iPyYGV4wbdtASWiiJ0tFvFuwiEiE',
  '张鹏':       '7iS8tCJqPGMmOp2m7HQCtVwiEiE',
  '张鹏（企业）': 'KfBhaSHKiix4KVy4bk0puWAiEiE',
  '张世瑶':     'j4zx91oiPZnJ8GY8OkNaCIQiEiE',
  '张维':       'E46oFu3T26gkzwENF8byKQiEiE',
  '张维（企业）': 'I0dJGTpMFMegBSUt84kCAwiEiE',
  '张维东':     'Rtz4jFFwmczzBXxLUJzJiPgiEiE',
  '张伟':       'niSMvg3AVxE6iioJ6rKuU0gAiEiE',
  '张伟（企业）': 'iSzPZeBzRVQGNBdryM3foZAiEiE',
  '张文龙':     'OiPZfB5xC6MZJWsppOg896QiEiE',
  '张翔':       't6YiPNDSXTFwSWiiJ0tFvFuwiEiE',
  '张新':       'q75S9MBpYP58GY8OkNaCIQiEiE',
  '张新（企业）': 'Wpv1s8txBCSChGon0dA5sQiEiE',
  '张轩':       'AKvKVdYIZcPzBXxLUJzJiPgiEiE',
  '张轩（企业）': 'NSEdY9xIXUYOKjqbGXcCwAiEiE',
  '张燕霞':     'kYBYS4G85XWn6nyefwRYPQiEiE',
  '张杨':       'H82xP7QrUvOOp2m7HQCtVwiEiE',
  '张杨（企业）': 't3CdETiiLrcE8F4snnbeS6wiEiE',
  '张长虹（企业）': 'QI5OzpenkMMOKjqbGXcCwAiEiE',
  '张喆':       'ZIyIliiSiPyOjSuuareuuxFAiEiE',
  '张喆（企业）': 'HnDVOmhjo6T16MOmmrZ4cwiEiE',
  '赵兵':       'Koa8u1BfOBv82a9qJmjRUQiEiE',
  '赵国盛':     'rIiS6aLl800tM6nk6iSyvqawiEiE',
  '赵莘':       'wpiiEHH567gzWIYyVs0VxfAiEiE',
  '赵莘（企业）': '472YwAzmhIbn6MhcXZ5gDAiEiE',
  '赵雪婷':     '28CH5B4iiK46ChGon0dA5sQiEiE',
  '赵雪婷（企业）': 'A3heYSvkkm4vw6iSNxc7FiigiEiE',
  '郑文杰':     'a4Lf2R8iPbEdkRrwiit4dmMAiEiE',
  '郑文杰（企业）': '3jDTlC1KBr7GHfMTc1wXBgiEiE',
};

// ═══════════════════════════════════════════════════════════════
// 合并映射: DASHBOARD 优先（高管主账号），MANAGER 补充
// ═══════════════════════════════════════════════════════════════

// 先去重: 名字同时出现在 DASHBOARD 和 MANAGER 中的，
// 优先用 DASHBOARD 的码（更可能是该人的主 DingTalk 账号）
const NAME_TO_DT_USERID = { ...MANAGER_CODES, ...DASHBOARD_CODES };
// DASHBOARD_CODES 后展开会覆盖 MANAGER_CODES 中同名的码
// 例如: '徐钢' 在 MANAGER 中是 '5eRziS...' (企业号),
//       在 DASHBOARD 中是 'JiPii1...' (个人号),
//       合并后使用 DASHBOARD 的 'JiPii1...'

// ═══════════════════════════════════════════════════════════════
// 主流程
// ═══════════════════════════════════════════════════════════════
async function main() {
  console.log('========================================');
  console.log('  修复 sys_users.user_id (数字工号→钉钉字母码)');
  console.log('  fix-rbac-ids.js');
  console.log('========================================\n');

  // 1. 读取 sys_users 全部记录
  const { data: rows, error } = await supabase
    .from('sys_users')
    .select('id, name, user_id, role')
    .order('id', { ascending: true });

  if (error) {
    console.error('❌ 查询 sys_users 失败:', error.message);
    process.exit(1);
  }

  console.log(`📊 DB 中共 ${rows.length} 条记录\n`);

  let updated = 0;
  let skipped = 0;  // 名字不在映射表中
  let noMatch = 0;  // 映射表有名字但 DB 中找不到

  // 2. 遍历映射表（而非遍历 DB）以确保每人都被处理
  for (const [name, dtUserId] of Object.entries(NAME_TO_DT_USERID)) {
    // 在 DB 中按名字精确匹配
    const matched = rows.filter(r => r.name === name);

    if (matched.length === 0) {
      console.log(`   ⚠️ 跳过: "${name}" — DB 中无此名字（可能未入库或已改名）`);
      noMatch++;
      continue;
    }

    if (matched.length > 1) {
      console.log(`   ⚠️ 跳过: "${name}" — DB 中有 ${matched.length} 条同名记录（需人工处理）`);
      skipped++;
      continue;
    }

    const row = matched[0];

    // 检查当前 user_id 是否已经是正确的字母码
    if (row.user_id === dtUserId) {
      console.log(`   ✅ 已正确: ${name} → user_id=${dtUserId} (无需更新)`);
      skipped++;
      continue;
    }

    // 更新
    const { error: updateErr } = await supabase
      .from('sys_users')
      .update({ user_id: dtUserId })
      .eq('id', row.id);

    if (updateErr) {
      console.error(`   ❌ 更新失败: ${name} id=${row.id} → ${updateErr.message}`);
      skipped++;
    } else {
      console.log(`   🔄 已修复: ${name} → user_id: "${row.user_id}" → "${dtUserId}"`);
      updated++;
    }
  }

  // ── 汇总 ──
  console.log(`\n${'='.repeat(60)}`);
  console.log(`  ✅ 修复完成`);
  console.log(`${'='.repeat(60)}`);
  console.log(`  已更新:   ${updated}`);
  console.log(`  跳过/正确: ${skipped}`);
  console.log(`  DB中无:   ${noMatch}`);
  console.log(`  ──`);
  console.log(`  映射总数:  ${Object.keys(NAME_TO_DT_USERID).length}`);
  console.log(`  DB总数:    ${rows.length}`);
  console.log(`${'='.repeat(60)}\n`);

  // 3. 列出 DB 中未被修复的记录（可能名字不在映射表中）
  const mappedNames = new Set(Object.keys(NAME_TO_DT_USERID));
  const unmapped = rows.filter(r => !mappedNames.has(r.name));
  if (unmapped.length > 0) {
    console.log(`📋 DB 中 ${unmapped.length} 条记录未找到映射（可能名字不匹配）:`);
    unmapped.forEach(r => {
      console.log(`   - id=${r.id} name="${r.name}" user_id="${r.user_id}" role=${r.role}`);
    });
    console.log('');
    console.log('💡 提示: 如果这些人在旧白名单中但名字格式不同（如缺全角括号），');
    console.log('   请手动更新 sys_users.user_id 为对应的钉钉字母码。\n');
  }
}

main().catch(err => {
  console.error('❌ 致命错误:', err);
  process.exit(1);
});