import React, { useState } from 'react';
import { CheckCircle2, Download, FileCode2, Play, ShieldAlert, XCircle } from 'lucide-react';
import {
  downloadExtensionZip,
  getPackagedFileManifest,
  getRulesSource,
} from '../lib/extensionBundle';
import { type TestCaseResult, runFullVerificationSuite } from '../lib/testSuite';

export const VerificationAndDocsView: React.FC = () => {
  const [testResults, setTestResults] = useState<TestCaseResult[]>([]);
  const [running, setRunning] = useState(false);
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  const [activeRuleTab, setActiveRuleTab] = useState<'firestore' | 'storage'>('firestore');

  const manifestFiles = getPackagedFileManifest();
  const rules = getRulesSource();

  const handleRunTests = async () => {
    setRunning(true);
    const res = await runFullVerificationSuite();
    setTestResults(res);
    setRunning(false);
  };

  const handleDownloadZip = async () => {
    const info = await downloadExtensionZip();
    setDownloadNote(`Downloaded ${info.filename} (${info.fileCount} files ready for Chrome Load Unpacked).`);
  };

  const passedCount = testResults.filter((r) => r.status === 'passed').length;

  return (
    <div className="space-y-6">
      {/* Downloadable ZIP & Installation Card */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Chrome Extension Manifest V3 Package
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Complete unpacked-ready extension bundle with Web Crypto PBKDF2, Liquid Glass UI, icons, and Firebase rules.
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadZip}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 dark:bg-white px-4 py-2.5 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Download Extension ZIP
          </button>
        </div>

        {downloadNote && (
          <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{downloadNote}</p>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              Chrome Installation Steps (Developer Mode)
            </h3>
            <ol className="list-decimal pl-5 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <li>Click <strong>Download Extension ZIP</strong> and extract the archive locally.</li>
              <li>Open <code className="font-mono">chrome://extensions</code> in Google Chrome.</li>
              <li>Enable <strong>Developer mode</strong> in the upper-right toggle.</li>
              <li>Click <strong>Load unpacked</strong> and select the extracted <code className="font-mono">iris-private-tabs-extension</code> folder.</li>
              <li>Open <code className="font-mono">mail.google.com</code> or the extension Dashboard to set your Master Password.</li>
            </ol>
          </div>

          <div className="space-y-2.5">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              Packaged Files ({manifestFiles.length})
            </h3>
            <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 space-y-1 text-xs font-mono">
              {manifestFiles.map((f) => (
                <div key={f.path} className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <FileCode2 className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    {f.path}
                  </span>
                  <span className="text-slate-400 tabular-nums shrink-0">{f.bytes} B</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Automated 19-Scenario Verification Suite */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Automated Verification &amp; Testing Report (19 Scenarios)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Executes live Web Crypto PBKDF2, URL matching, lockout cooldown, session isolation, and Firebase rule checks.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRunTests}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 dark:bg-white px-4 py-2 text-xs font-semibold text-white dark:text-slate-950 hover:opacity-90 disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running Suite...' : 'Run All 19 Tests'}
          </button>
        </div>

        {testResults.length > 0 && (
          <div className="space-y-3">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
              Passed {passedCount} / {testResults.length} verification checks
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-semibold">ID</th>
                    <th className="py-2 pr-3 font-semibold">Scenario</th>
                    <th className="py-2 pr-3 font-semibold">Category</th>
                    <th className="py-2 pr-3 font-semibold">Result</th>
                    <th className="py-2 font-semibold">Observed Verification</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 tabular-nums">
                  {testResults.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-mono text-slate-500">{r.id}</td>
                      <td className="py-2 pr-3 font-medium text-slate-900 dark:text-white">
                        {r.scenario}
                      </td>
                      <td className="py-2 pr-3 text-slate-500 dark:text-slate-400">{r.category}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            r.status === 'passed'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {r.status === 'passed' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          {r.status === 'passed' ? 'Passed' : 'Failed'} ({r.durationMs}ms)
                        </span>
                      </td>
                      <td className="py-2 text-slate-600 dark:text-slate-300">{r.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Firebase Rules & Known Platform Limitations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Firebase Security Rules
            </h3>
            <div className="inline-flex gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveRuleTab('firestore')}
                className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                  activeRuleTab === 'firestore'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                firestore.rules
              </button>
              <button
                type="button"
                onClick={() => setActiveRuleTab('storage')}
                className={`px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                  activeRuleTab === 'storage'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                storage.rules
              </button>
            </div>
          </div>
          <pre className="max-h-72 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-[11px] font-mono text-slate-700 dark:text-slate-300 leading-relaxed">
            {activeRuleTab === 'firestore' ? rules.firestore : rules.storage}
          </pre>
        </section>

        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Known Chrome Platform Limitations
            </h3>
          </div>
          <ul className="list-disc pl-5 space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            <li>
              <strong>Extension Uninstall / Disable:</strong> By design, Chrome does not allow standard extensions to prevent users from opening <code className="font-mono">chrome://extensions</code> to disable or remove an extension. Use separate OS accounts or Chrome Guest mode policies for untrusted physical access.
            </li>
            <li>
              <strong>Incognito Mode:</strong> Extensions do not run in Incognito windows unless explicitly enabled per extension in Chrome settings.
            </li>
            <li>
              <strong>First-Paint Race Condition:</strong> On fast local disk/cache restores, Chrome may briefly allocate the target tab before <code className="font-mono">webNavigation.onBeforeNavigate</code> redirects; <code className="font-mono">content_shield.js</code> injects a synchronous <code className="font-mono">document_start</code> concealment stylesheet to mitigate visual leaks.
            </li>
            <li>
              <strong>MV3 Remote Code Policy:</strong> Chrome Manifest V3 forbids loading external Firebase SDK scripts from CDNs; the extension uses direct Firebase REST endpoints (<code className="font-mono">lib/firebase-rest.js</code>) for Firestore and Storage sync.
            </li>
            <li>
              <strong>Real-Browser vs. Simulator Testing:</strong> In-browser verification tests run real Web Crypto PBKDF2 and rule/domain logic; Chrome runtime APIs (<code className="font-mono">webNavigation</code>, <code className="font-mono">idle</code>, <code className="font-mono">alarms</code>) require loading the unpacked extension inside Chrome for final end-to-end browser verification.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
};
