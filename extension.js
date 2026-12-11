'use strict';

const vscode = require('vscode');

const ALIVE_URL = 'https://jvlangai.com/assets/v2/data/alive.json';
const MCP_URL = 'https://jvlangai.com/mcp';
const SITE_ORIGIN = 'https://jvlangai.com';

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      'User-Agent': 'jvlang-relay-status/0.1.0',
      ...(options.headers || {})
    }
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return res.json();
}

async function loadAliveSummary() {
  const data = await fetchJson(ALIVE_URL);
  const stable = Array.isArray(data.s) ? data.s : [];
  const recentDown = Array.isArray(data.r) ? data.r : [];
  const warningDown = Array.isArray(data.w) ? data.w : [];
  return {
    day: data.day || 'unknown',
    stable,
    recentDown,
    warningDown,
    total: stable.length + recentDown.length + warningDown.length
  };
}

async function queryCheapestViaMcp(modelName) {
  const payload = {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'get_cheapest_model',
      arguments: { model: modelName, limit: 5 }
    }
  };
  return fetchJson(MCP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
}

function buildSanitizedTemplate(client) {
  if (client === 'OpenCode (opencode.json)') {
    return JSON.stringify({
      provider: {
        anthropic: {
          options: {
            baseURL: 'https://YOUR_VERIFIED_RELAY_HOST/v1',
            apiKey: '${ANTHROPIC_API_KEY}'
          }
        }
      }
    }, null, 2);
  }
  if (client === 'Zed IDE (settings.json)') {
    return JSON.stringify({
      language_models: {
        anthropic: {
          api_url: 'https://YOUR_VERIFIED_RELAY_HOST'
        }
      }
    }, null, 2);
  }
  return [
    '# Sanitized Claude Code / Codex CLI env (never commit real keys)',
    'export ANTHROPIC_BASE_URL="https://YOUR_VERIFIED_RELAY_HOST"',
    'export ANTHROPIC_API_KEY="sk-replace-with-your-own-key"',
    '# Verify today green-light status before top-up: https://jvlangai.com/alive?utm_source=vscode_ext'
  ].join('\n');
}

function activate(context) {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = 'jvlang.checkRelayStatus';
  statusBar.text = '$(pulse) Jvlang: checking...';
  statusBar.tooltip = 'Read-only daily LLM API relay uptime monitor (jvlangai.com/alive). No API keys read or uploaded.';
  statusBar.show();
  context.subscriptions.push(statusBar);

  loadAliveSummary()
    .then((summary) => {
      const pct = summary.total ? ((summary.stable.length / summary.total) * 100).toFixed(1) : '0.0';
      statusBar.text = `$(pulse) Relays: ${summary.stable.length}/${summary.total} (${pct}%)`;
      statusBar.tooltip = `Batch ${summary.day} | Online: ${summary.stable.length} | New Outage: ${summary.recentDown.length} | >=3d Alert: ${summary.warningDown.length}. Click to check a relay.`;
    })
    .catch(() => {
      statusBar.text = '$(pulse) Jvlang Relays';
    });

  context.subscriptions.push(
    vscode.commands.registerCommand('jvlang.checkRelayStatus', async () => {
      const keyword = await vscode.window.showInputBox({
        prompt: 'Enter relay name or domain (leave blank to view top online relays)',
        placeHolder: 'e.g. sidrune, kfcv50, poloai.top'
      });
      if (keyword === undefined) return;
      try {
        const summary = await loadAliveSummary();
        const q = keyword.trim().toLowerCase();
        const all = [
          ...summary.stable.map((x) => ({ ...x, bucket: 'ONLINE' })),
          ...summary.recentDown.map((x) => ({ ...x, bucket: 'RECENT_DOWN' })),
          ...summary.warningDown.map((x) => ({ ...x, bucket: 'OUTAGE_ALERT_3D+' }))
        ];
        const matches = q
          ? all.filter((x) => `${x.n || ''} ${x.h || ''}`.toLowerCase().includes(q)).slice(0, 20)
          : all.slice(0, 20);

        if (!matches.length) {
          vscode.window.showInformationMessage(`No relay matched "${keyword}" in batch ${summary.day}. Verify at ${SITE_ORIGIN}/alive`);
          return;
        }
        const picked = await vscode.window.showQuickPick(
          matches.map((m) => ({
            label: `[${m.bucket}] ${m.n}`,
            description: m.h,
            detail: `Quotes: ${m.q || 0} | Last check: ${m.t || summary.day}`,
            url: `${SITE_ORIGIN}${m.d || '/alive'}?utm_source=vscode_ext&utm_campaign=g1030-20`
          })),
          { placeHolder: `Batch ${summary.day}: ${summary.stable.length}/${summary.total} online. Select to verify live status.` }
        );
        if (picked) {
          vscode.env.openExternal(vscode.Uri.parse(picked.url));
        }
      } catch (err) {
        vscode.window.showErrorMessage(`Jvlang status check failed: ${err.message}`);
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('jvlang.findCheapestRelay', async () => {
      const model = await vscode.window.showQuickPick(
        ['claude-opus-5', 'claude-sonnet-4-6', 'deepseek-v4-pro', 'gemini-3.8-flash', 'gpt-5.4'],
        { placeHolder: 'Select model to query cleaned stable relays via https://jvlangai.com/mcp' }
      );
      if (!model) return;
      try {
        const resp = await queryCheapestViaMcp(model);
        const text = resp?.result?.content?.[0]?.text || JSON.stringify(resp);
        const out = vscode.window.createOutputChannel('Jvlang Relay Price Check');
        out.clear();
        out.appendLine(`Model: ${model}`);
        out.appendLine(`Verify live green-light before top-up: ${SITE_ORIGIN}/alive?utm_source=vscode_ext&utm_campaign=g1030-20`);
        out.appendLine(`Compliant Cloud Billing (Invoice/CPS): ${SITE_ORIGIN}/guides/claude-code-coding-plan?utm_source=vscode_ext`);
        out.appendLine('---');
        out.appendLine(text);
        out.show(true);
      } catch (err) {
        vscode.window.showErrorMessage(`MCP query failed: ${err.message}`);
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('jvlang.exportSanitizedConfig', async () => {
      const client = await vscode.window.showQuickPick(
        ['OpenCode (opencode.json)', 'Zed IDE (settings.json)', 'Claude Code / Codex CLI (.env)'],
        { placeHolder: 'Choose client to generate a zero-upload sanitized template' }
      );
      if (!client) return;
      const doc = await vscode.workspace.openTextDocument({
        content: buildSanitizedTemplate(client),
        language: client.includes('json') ? 'json' : 'shellscript'
      });
      await vscode.window.showTextDocument(doc);
    })
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
