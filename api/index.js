'use strict';

// مدخل Vercel Serverless: كل طلبات /api/* تُعاد كتابتها إلى هذه الدالة (انظر vercel.json).
// الخادم الكامل (server.js) يعمل كما هو محلياً أو على أي استضافة Node، وهنا نعيد استخدام نفس المعالج.
// ملاحظة: app.js في الجذر هو تطبيق المتصفح وليس خادماً — لا تستورده هنا أبداً.
const { handler } = require('../server.js');

module.exports = function vercelHandler(req, res) {
  return handler(req, res);
};
