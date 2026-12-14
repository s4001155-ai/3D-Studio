'use strict';

const assert = require('node:assert/strict');
const { resolveObjectPlan } = require('../generated-plan.cjs');

const base = { name: 'Панель', kind: 'box', size: [80, 5, 50] };
const support = { name: 'Опора', kind: 'box', size: [5, 35, 5], anchor: { part: 0, face: 'bottom' } };
function makePlan(parts) {
  return resolveObjectPlan({ name: 'Сборка', parts });
}

const duplicate = makePlan([base, support, { ...support, name: 'Другая опора' }]);
assert.equal(duplicate.error, 'output');
assert.match(duplicate.reason, /совпали/);

const corners = makePlan([base, { ...support, anchor: { part: 0, align: ['both', 'before', 'both'] } }]);
assert.deepEqual(corners.parts.slice(1).map(part => part.position), [
  [-37.5, -17.5, -22.5], [-37.5, -17.5, 22.5], [37.5, -17.5, -22.5], [37.5, -17.5, 22.5]
]);

const profile = { name: 'Контур', kind: 'profile', thickness: 2, outline: [[0, 0], [8, 0], [4, 3]] };
assert.match(makePlan([{ ...profile, outline: [[0, 0], [8, 0], [4, 3], [8, 0]] }]).reason, /повторяется/);
assert.equal(makePlan([profile, { ...profile, outline: [[8, 0], [0, 0], [4, 3]] }]).error, 'output');
assert.equal(makePlan([profile, { ...profile, outline: [[0, 0], [8, 0], [0, 3]] }]).parts.length, 2);
console.log('Generated placement, repeated geometry and contour identity passed.');
