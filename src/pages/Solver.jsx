import React from 'react';
import SolverPanel from '../components/SolverPanel.jsx';
import { Icon } from '../ui.jsx';

export default function Solver({ toast }) {
  return (
    <div className="page">
      <header className="page-head"><div><h1>Solver</h1><p className="muted">Choose which reCAPTCHA types profiles should handle, and how.</p></div></header>
      <div className="banner warn"><Icon name="alert" /><span>No solver service is connected yet, so these settings are saved but nothing is solved. Credits and solve statistics will appear here once a service is connected.</span></div>
      <SolverPanel toast={toast} className="wide" />
    </div>
  );
}
