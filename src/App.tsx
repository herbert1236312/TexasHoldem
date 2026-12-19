import { useState } from 'react';
import { BattleTable } from './components/BattleTable';
import { HandHistory } from './components/HandHistory';
import { HeadsUpTrainer } from './components/HeadsUpTrainer';
import { PreflopIcmTrainer } from './components/PreflopIcmTrainer';
import { PushFoldTrainer } from './components/PushFoldTrainer';
import { RfiTrainer } from './components/RfiTrainer';
import { RiverTrainer } from './components/RiverTrainer';
import { SolverTrainer } from './components/SolverTrainer';
import { StudyLab } from './components/StudyLab';

type Mode = 'push' | 'hu' | 'rfi' | 'river' | 'solver' | 'study' | 'icm' | 'battle' | 'history';

const TABS: { id: Mode; label: string; hint: string }[] = [
  { id: 'push', label: '推弃练习', hint: '短码全下' },
  { id: 'hu', label: '单挑推弃', hint: 'HU Nash' },
  { id: 'rfi', label: '开局范围', hint: 'RFI 边界' },
  { id: 'river', label: '河牌赔率', hint: '底池赔率' },
  { id: 'solver', label: '求解器练习', hint: '真实 WASM' },
  { id: 'study', label: '研究求解', hint: '本地 GTOpen' },
  { id: 'icm', label: '翻前 ICM', hint: '6-max 固定牌库' },
  { id: 'battle', label: 'AI 对战', hint: '6-max MTT' },
  { id: 'history', label: '牌局历史', hint: '记录与回放' },
];

export default function App() {
  const [mode, setMode] = useState<Mode>('push');

  return (
    <div className="app-shell">
      <header className="site-header">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            ♠
          </div>
          <div>
            <div className="brand-name">GTO LAB</div>
            <div className="brand-sub">德州扑克 · 训练场</div>
          </div>
        </div>


        <div className="header-tagline">
          <span className="pulse-dot" aria-hidden="true" />
          学范围边界 · 算底池赔率 · 跑真实求解 · 打完整锦标赛
        </div>
      </header>

      <nav className="mode-tabs" aria-label="训练模式">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`mode-tab${mode === tab.id ? ' is-active' : ''}`}
            onClick={() => setMode(tab.id)}
            aria-current={mode === tab.id ? 'page' : undefined}
          >
            <span>{tab.label}</span>
            <small>{tab.hint}</small>
          </button>
        ))}
      </nav>

      <main className="site-main">
        {mode === 'push' && <PushFoldTrainer />}
        {mode === 'hu' && <HeadsUpTrainer />}
        {mode === 'rfi' && <RfiTrainer />}
        {mode === 'river' && <RiverTrainer />}
        {mode === 'solver' && <SolverTrainer />}
        {mode === 'study' && <StudyLab />}
        {mode === 'icm' && <PreflopIcmTrainer />}
        {mode === 'battle' && <BattleTable />}
        {mode === 'history' && <HandHistory />}
      </main>

      <footer className="site-footer">
        <div>
          <strong>数据与范围</strong>
          <p>
            翻前推弃：<a href="https://www.rangemyhand.com" target="_blank" rel="noreferrer">RangeMyHand</a>（CC BY 4.0）。
            单挑 Nash 与 6-max RFI：<a href="https://github.com/cpunk7385-sys/preflop-ranges" target="_blank" rel="noreferrer">cpunk7385-sys/preflop-ranges</a>
            （CC0）。AI 为阶段一启发式，不代表实时 GTO 求解结果。
          </p>
        </div>
        <div>
          <strong>真实后翻牌求解</strong>
          <p>
            “求解器练习”使用 <a href="https://github.com/ucsandman/postflop" target="_blank" rel="noreferrer">ucsandman/postflop</a>（MIT）
            构建的 WASM 求解器，在本机浏览器里跑单挑后翻牌 chipEV 求解，并展示根节点范围策略与混合频率。
          </p>
        </div>
        <div>
          <strong>本地 MTT 研究求解</strong>
          <p>
            “研究求解”与“翻前 ICM”通过本机 Study API 调用 <a href="https://github.com/MatthewPDingle/GTOpen" target="_blank" rel="noreferrer">GTOpen</a>（Apache-2.0），
            支持 6-max 翻前 ICM 与 3-way 后翻牌 ICM；翻前 ICM 使用本地预计算牌库，求解需要先启动本地 GTOpen，详见 README。
          </p>
        </div>
      </footer>
    </div>
  );
}
