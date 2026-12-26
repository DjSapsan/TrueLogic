<script lang="ts">
  import type { Formula, PanelProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import { NAME } from '../../library'
  import type { OwnRule } from './check'
  import { schematic, shared } from './shared.svelte'

  interface Props {
    parse: PanelProps['parse']
    spell: PanelProps['spell']
    /** Undefined while it is not known yet. */
    verdict(rule: OwnRule): 'valid' | 'invalid' | 'unknown' | undefined
  }
  const { parse, spell, verdict }: Props = $props()

  const MARK = { valid: '✓', invalid: '✗', unknown: '?' }
  let name = $state('')
  let premises = $state('')
  let conclusion = $state('')
  let problem = $state('')

  /** The formula, or tells what is wrong with it. */
  function read(text: string): Formula | null {
    const parsed = parse(text)
    if (parsed.ok) return parsed.formula
    problem = `${text.trim()}: ${t(`parse.${parsed.code}`, { char: String.fromCodePoint(text.codePointAt(parsed.at) ?? 32) })}`
    return null
  }

  function save() {
    problem = ''
    const all = [...(premises.trim() ? premises.split(',') : []), conclusion].map(read)
    if (all.some((f) => !f)) return
    const rule = { name: name.trim(), premises: all.slice(0, -1) as Formula[], conclusion: all.at(-1)! }
    if (rule.premises.length > 4 || !schematic(rule)) {
      problem = t('deduce.own.schema')
      return
    }
    shared.keepRule(rule)
    if (!shared.failed) name = premises = conclusion = ''
  }
</script>

<details>
  <summary>{t('deduce.own')}{shared.rules.length ? ` (${shared.rules.length})` : ''}</summary>
  <p>{t('deduce.own.info')}</p>
  {#each shared.rules as rule (rule.name)}
    {const status = $derived(verdict(rule))}
    <div class="rule">
      <span class={['mark', status]} title={status && t(`deduce.own.${status}`)} aria-label={status && t(`deduce.own.${status}`)} role="img">{status ? MARK[status] : '…'}</span>
      <span class="text">{rule.name} <small>{rule.premises.map(spell).join(', ')} ∴ {spell(rule.conclusion)}</small></span>
      <button class="quiet" title={t('deduce.own.delete', { name: rule.name })} aria-label={t('deduce.own.delete', { name: rule.name })} onclick={() => shared.dropRule(rule.name)}>×</button>
    </div>
  {/each}
  <form
    onsubmit={(e) => {
      e.preventDefault()
      if (name.trim() && conclusion.trim()) save()
    }}
  >
    <input bind:value={name} maxlength={NAME} placeholder={t('deduce.own.name')} aria-label={t('deduce.own.name')} autocomplete="off" />
    <input bind:value={premises} maxlength="1000" placeholder={t('deduce.own.premises')} aria-label={t('deduce.own.premises.label')} autocomplete="off" autocapitalize="off" spellcheck="false" />
    <input bind:value={conclusion} maxlength="1000" placeholder={t('deduce.own.conclusion')} aria-label={t('deduce.own.conclusion.label')} autocomplete="off" autocapitalize="off" spellcheck="false" />
    <button disabled={!name.trim() || !conclusion.trim()}>{t('deduce.own.save')}</button>
    {#if problem}<p role="alert">{problem}</p>{/if}
  </form>
</details>

<style>
  details {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  summary {
    font-size: 17px;
  }
  p {
    margin: 6px 0;
    font-size: 16px;
  }
  p:not([role]) {
    color: var(--dim);
  }
  .rule {
    display: flex;
    align-items: baseline;
    gap: 8px;
  }
  .text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .valid {
    color: var(--ok);
  }
  .invalid {
    color: var(--bad);
  }
  .quiet {
    padding: 2px 8px;
    color: var(--dim);
  }
  form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 8px;
  }
</style>
