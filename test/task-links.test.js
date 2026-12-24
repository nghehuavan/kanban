import assert from 'node:assert/strict';
import { test } from 'node:test';
import { md, taskLinks } from '../public/js/ui.js';

const links = (text) => taskLinks(md(text));
test('links to a task and to one of its steps', () => {
  assert.equal(links('[Login](task:12/plan)'), '<p><button class="link-button" type="button" data-task="12" data-step="plan">Login</button></p>');
  assert.equal(links('See [A](task:1) and [B](task:2).'), '<p>See <button class="link-button" type="button" data-task="1" data-step="">A</button> and <button class="link-button" type="button" data-task="2" data-step="">B</button>.</p>');
});
test('nothing else becomes a link', () => {
  assert.ok(!links('[<script>x</script>](task:1)').includes('<script>'));
  assert.ok(!links('[x](javascript:alert(1))').includes('<button'));
  assert.ok(!links('[x](task:1/other)').includes('<button'));
  assert.ok(!links('[x](task:1" onclick="alert(1))').includes('<button'));
});
test('a title may contain brackets', () => {
  assert.equal(links('[[BUG] Fix [UI] now](task:2)'), '<p><button class="link-button" type="button" data-task="2" data-step="">[BUG] Fix [UI] now</button></p>');
});
