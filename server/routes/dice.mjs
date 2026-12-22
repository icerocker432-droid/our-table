// Direct dice endpoint. Play-by-post style use; live tables roll over Socket.IO.
import { Router } from 'express';
import { requireAuth } from '../auth.mjs';
import { rollFormula } from '../lib/dice.mjs';
import { badRequest } from '../lib/util.mjs';

export const diceRouter = Router();
diceRouter.use(requireAuth);

diceRouter.post('/roll', (req, res) => {
  const formula = typeof req.body?.formula === 'string' ? req.body.formula.slice(0, 80) : '';
  const mode = ['advantage', 'disadvantage'].includes(req.body?.mode) ? req.body.mode : 'normal';

  try {
    res.json({ roll: rollFormula(formula, { mode }) });
  } catch (error) {
    badRequest(res, error.message);
  }
});
