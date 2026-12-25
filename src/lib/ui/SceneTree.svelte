<script lang="ts">
	import type { SceneNode } from '../core/ir/types.ts';

	let { nodes }: { nodes: readonly SceneNode[] } = $props();
</script>

{#snippet branch(list: readonly SceneNode[])}
	<ul>
		{#each list as node (node.id)}
			<li>
				<span class="id">{node.id}</span>
				<span class="type">{node.type}</span>
				{#if node.children && node.children.length > 0}
					{@render branch(node.children)}
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#if nodes.length > 0}
	<div class="tree">{@render branch(nodes)}</div>
{:else}
	<p class="empty">-</p>
{/if}

<style>
	.tree {
		font-size: 0.8rem;
	}

	ul {
		list-style: none;
		margin: 0;
		padding-inline-start: 0.9rem;
	}

	.tree > ul {
		padding-inline-start: 0;
	}

	.id {
		color: #e2e8f0;
		font-weight: 500;
	}

	.type {
		color: #94a3b8;
		font-family: ui-monospace, monospace;
		font-size: 0.75rem;
		margin-inline-start: 0.4rem;
	}

	.empty {
		color: #94a3b8;
		font-size: 0.8rem;
	}
</style>
