'use strict';

const { renderApp, renderAuth } = require('./layout');
const { icon } = require('./ui');

function errorPage(ctx, { code, title, text, backHref = '/', backLabel = 'Back to dashboard' }) {
  const body = `<section class="panel error-panel">
    <p class="error-code mono">${code}</p>
    <h2 class="error-title">${title}</h2>
    <p class="error-text">${text}</p>
    <a class="btn btn-primary" href="${backHref}">${icon('arrow', 'icon-flip')} ${backLabel}</a>
  </section>`;

  if (ctx && ctx.user && ctx.role) {
    return renderApp(ctx, {
      title: `Error ${code}`,
      kicker: `Error ${code}`,
      heading: title,
      sub: '',
      active: '',
      crumbs: ['Error'],
      body,
    });
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Error ${code} · VxPanel</title>
  <meta name="theme-color" content="#0e1112">
  <meta name="robots" content="noindex, nofollow">
  <link rel="icon" href="/assets/img/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/assets/css/app.css">
</head>
<body class="auth-body error-body">
  <main class="error-standalone">
    <a class="brand" href="/"><img src="/assets/img/logo-mark.svg" width="28" height="28" alt=""><span>VxPanel</span></a>
    ${body}
    <p class="auth-footnote"><span class="watermark"><a href="https://github.com/Vxlancity" target="_blank" rel="noopener noreferrer">Made by Vxlancity</a><span>and xTobiiLive</span></span></p>
  </main>
</body>
</html>`;
}

module.exports = { errorPage, renderAuth };
