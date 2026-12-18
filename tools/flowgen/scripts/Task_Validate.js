
var html = vars.html || "";
var prev = vars.Var_Validation;
var attempt = (prev && prev.attempt ? prev.attempt : 0) + 1;
var problems = [];
if (!/^\s*<!doctype html>/i.test(html)) problems.push("Output must be a full HTML document starting with <!DOCTYPE html>");
if (!/<\/html>\s*$/i.test(html)) problems.push("Document is incomplete: missing closing </html>");
if (html.length > 60000) problems.push("File is " + html.length + " characters; keep it under 60 KB");
if (/<script[^>]*\ssrc\s*=/i.test(html)) problems.push("External <script src> is not allowed; inline all JavaScript");
if (/<link[^>]*\shref\s*=\s*["']?(https?:)?\/\//i.test(html)) problems.push("External stylesheets or fonts are not allowed");
if (/@import\s+(url\()?["']?(https?:)?\/\//i.test(html)) problems.push("CSS @import of remote files is not allowed");
if (/<(img|iframe|video|audio|source)[^>]*\ssrc\s*=\s*["']?(https?:)?\/\//i.test(html)) problems.push("Remote images or embeds are not allowed");
if (/\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|new\s+EventSource|sendBeacon/.test(html)) problems.push("Network calls (fetch, XMLHttpRequest, WebSocket, EventSource, sendBeacon) are not allowed");
return { isValid: problems.length === 0, error: problems.join("; "), attempt: attempt };
