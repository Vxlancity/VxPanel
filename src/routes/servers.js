'use strict';

const { requirePerm } = require('../guards');
const { serversPage, serverDetailPage } = require('../views/servers');
const { demoServer } = require('../demoServers');

function registerServers(app) {
  app.get('/servers', requirePerm('servers.view'), (req, res) => {
    res.type('html').send(serversPage(req.ctx));
  });

  app.get('/servers/:id', requirePerm('servers.view'), (req, res) => {
    const server = demoServer(req.params.id);
    if (!server) {
      req.ctx.flashError = 'not-found';
      return res.redirect('/servers?err=not-found');
    }
    const tab = typeof req.query.tab === 'string' ? req.query.tab : 'overview';
    return res.type('html').send(serverDetailPage(req.ctx, server, tab));
  });
}

module.exports = { registerServers };
