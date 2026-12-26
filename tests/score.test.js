const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  formatOvers,
  calculateRunRate,
  applyDelivery,
  computeInningsStats,
} = require('../server/score');
const { validateDemoMatchRules } = require('../server/data/validateDemoMatch');

function makeState(overrides = {}) {
  return {
    innings: 1,
    oversLimit: 20,
    target: null,
    battingOrder: [
      'Batter 1',
      'Batter 2',
      'Batter 3',
      'Batter 4',
      'Batter 5',
      'Batter 6',
      'Batter 7',
      'Batter 8',
      'Batter 9',
      'Batter 10',
      'Batter 11',
    ],
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overNum: 1,
    ballNumInOver: 0,
    legalBallsInOver: 0,
    striker: 'Batter 1',
    nonStriker: 'Batter 2',
    nextBatterIndex: 2,
    bowler: 'Bowler A',
    ...overrides,
  };
}

describe('score.js pure cricket rules', () => {
  it('handles zero balls for overs and run rate', () => {
    assert.equal(formatOvers(0), '0.0');
    assert.equal(formatOvers(76), '12.4');
    assert.equal(calculateRunRate(0, 0), 0);
    assert.equal(calculateRunRate(60, 36), 10);
  });

  it('handles wides: adds runs, not a legal ball, does not rotate strike on 1 wide', () => {
    const start = makeState();
    const { ballRecord, nextState } = applyDelivery(start, {
      runsOffBat: 0,
      extras: 1,
      extraType: 'wide',
      isWicket: false,
      bowler: 'Bowler A',
    });

    assert.equal(ballRecord.isLegal, false);
    assert.equal(ballRecord.totalRuns, 1);
    assert.equal(nextState.runs, 1);
    assert.equal(nextState.legalBalls, 0);
    assert.equal(nextState.legalBallsInOver, 0);
    assert.equal(nextState.ballNumInOver, 1);
    assert.equal(nextState.striker, 'Batter 1');
    assert.equal(nextState.nonStriker, 'Batter 2');
  });

  it('handles no-balls: adds 1 + bat runs, not a legal ball, rotates strike only on odd bat runs', () => {
    const start = makeState();
    const { ballRecord: nb0, nextState: s1 } = applyDelivery(start, {
      runsOffBat: 0,
      extras: 1,
      extraType: 'noball',
      isWicket: false,
      bowler: 'Bowler A',
    });
    assert.equal(nb0.isLegal, false);
    assert.equal(nb0.totalRuns, 1);
    assert.equal(s1.legalBalls, 0);
    assert.equal(s1.striker, 'Batter 1');

    const { ballRecord: nb1, nextState: s2 } = applyDelivery(s1, {
      runsOffBat: 1,
      extras: 1,
      extraType: 'noball',
      isWicket: false,
      bowler: 'Bowler A',
    });
    assert.equal(nb1.isLegal, false);
    assert.equal(nb1.totalRuns, 2);
    assert.equal(s2.runs, 3);
    assert.equal(s2.legalBalls, 0);
    assert.equal(s2.striker, 'Batter 2');
    assert.equal(s2.nonStriker, 'Batter 1');
  });

  it('rotates strike on odd runs and brings in new batter on wicket', () => {
    let state = makeState();

    // 1 run -> swap strike
    ({ nextState: state } = applyDelivery(state, {
      runsOffBat: 1,
      extras: 0,
      extraType: null,
      isWicket: false,
      bowler: 'Bowler A',
    }));
    assert.equal(state.striker, 'Batter 2');
    assert.equal(state.nonStriker, 'Batter 1');

    // Wicket on Batter 2 -> Batter 3 comes in on strike
    const { ballRecord, nextState } = applyDelivery(state, {
      runsOffBat: 0,
      extras: 0,
      extraType: null,
      isWicket: true,
      wicketType: 'bowled',
      bowler: 'Bowler A',
    });
    assert.equal(ballRecord.playerOut, 'Batter 2');
    assert.equal(nextState.wickets, 1);
    assert.equal(nextState.striker, 'Batter 3');
    assert.equal(nextState.nonStriker, 'Batter 1');
  });

  it('handles end of over: advances over and swaps strike (double swap on 6th-ball single)', () => {
    // 5 legal balls done, 1 left in over 1
    const stateBefore6th = makeState({
      legalBalls: 5,
      overNum: 1,
      ballNumInOver: 5,
      legalBallsInOver: 5,
      striker: 'Batter 1',
      nonStriker: 'Batter 2',
    });

    // Dot on 6th ball -> end of over swaps strike to Batter 2
    const dotEnd = applyDelivery(stateBefore6th, {
      runsOffBat: 0,
      extras: 0,
      extraType: null,
      isWicket: false,
      bowler: 'Bowler A',
    }).nextState;
    assert.equal(dotEnd.overCompleted, true);
    assert.equal(dotEnd.overNum, 2);
    assert.equal(dotEnd.legalBallsInOver, 0);
    assert.equal(dotEnd.striker, 'Batter 2');

    // Single on 6th ball -> swap for 1 run + swap for end of over => Batter 1 keeps strike
    const singleEnd = applyDelivery(stateBefore6th, {
      runsOffBat: 1,
      extras: 0,
      extraType: null,
      isWicket: false,
      bowler: 'Bowler A',
    }).nextState;
    assert.equal(singleEnd.overCompleted, true);
    assert.equal(singleEnd.striker, 'Batter 1');
  });

  it('ends innings on all out (10th wicket)', () => {
    const state = makeState({
      wickets: 9,
      striker: 'Batter 10',
      nonStriker: 'Batter 11',
      nextBatterIndex: 11,
    });

    const { nextState } = applyDelivery(state, {
      runsOffBat: 0,
      extras: 0,
      extraType: null,
      isWicket: true,
      wicketType: 'caught',
      bowler: 'Bowler A',
    });

    assert.equal(nextState.wickets, 10);
    assert.equal(nextState.allOut, true);
    assert.equal(nextState.inningsCompleted, true);
  });

  it('ends chase immediately when target is reached', () => {
    const state = makeState({
      innings: 2,
      target: 150,
      runs: 147,
      wickets: 3,
      legalBalls: 92,
      overNum: 16,
      ballNumInOver: 2,
      legalBallsInOver: 2,
    });

    const { nextState } = applyDelivery(state, {
      runsOffBat: 4,
      extras: 0,
      extraType: null,
      isWicket: false,
      bowler: 'Bowler B',
    });

    assert.equal(nextState.runs, 151);
    assert.equal(nextState.targetChased, true);
    assert.equal(nextState.inningsCompleted, true);
  });

  it('computes batters and bowler stats accurately from balls (including 0 balls)', () => {
    const empty = computeInningsStats([], ['Batter 1', 'Batter 2']);
    assert.equal(empty.striker.name, 'Batter 1');
    assert.equal(empty.nonStriker.name, 'Batter 2');
    assert.equal(empty.bowler, null);
  });

  it('validates demo match generator rules across 10 loops', () => {
    const summary = validateDemoMatchRules();
    assert.equal(summary.loopsValidated, 10);
  });
});
