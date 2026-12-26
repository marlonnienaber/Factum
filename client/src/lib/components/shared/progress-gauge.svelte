<script lang="ts">
	import { Progress } from 'bits-ui';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion, Tween } from 'svelte/motion';

	type Props = {
		percentage: number;
		label: string;
		valueText: string;
	};

	const red = 0;
	const orange = 30;
	const yellow = 60;
	const green = 120;
	const progressColorStops = [
		{ percentage: 0, hue: red },
		{ percentage: 55, hue: orange },
		{ percentage: 85, hue: yellow },
		{ percentage: 100, hue: green }
	];
	const arcCenter = { x: 100, y: 100 };
	const arcRadius = 88;
	const arcStrokeWidth = 16;
	const arcSweepDegrees = 240;
	const percentageCenterY = arcCenter.y - 4;
	const arcPath = getArcPath();
	const viewBoxTop = arcCenter.y - arcRadius - arcStrokeWidth / 2;
	const viewBoxHeight = getViewBoxBottom() - viewBoxTop;

	let { percentage, label, valueText }: Props = $props();
	const animatedPercentage = Tween.of(() => percentage, {
		duration: () => (prefersReducedMotion.current ? 0 : 600),
		easing: cubicOut
	});
	const progressColor = $derived(getProgressColor(animatedPercentage.current));

	/**
	 * Returns an SVG path for an arc that opens at the bottom and is symmetric around the vertical axis through its center.
	 */
	function getArcPath(): string {
		const startAngle = 90 + (360 - arcSweepDegrees) / 2;
		const endAngle = startAngle + arcSweepDegrees;
		const start = getArcPoint(startAngle);
		const end = getArcPoint(endAngle);
		const largeArcFlag = arcSweepDegrees > 180 ? 1 : 0;
		return `M ${start.x} ${start.y} A ${arcRadius} ${arcRadius} 0 ${largeArcFlag} 1 ${end.x} ${end.y}`;
	}

	function getArcPoint(angleInDegrees: number): { x: number; y: number } {
		const angleInRadians = (angleInDegrees * Math.PI) / 180;
		return {
			x: arcCenter.x + arcRadius * Math.cos(angleInRadians),
			y: arcCenter.y + arcRadius * Math.sin(angleInRadians)
		};
	}

	function getViewBoxBottom(): number {
		const arcEndY = getArcPoint(90 + (360 - arcSweepDegrees) / 2).y;
		return arcEndY + arcStrokeWidth / 2;
	}

	/**
	 * Returns an HSL color by interpolating the hue between the configured percentage stops surrounding the value.
	 */
	function getProgressColor(value: number): string {
		const nextStop = progressColorStops.find((stop) => stop.percentage >= value) ?? progressColorStops.at(-1)!;
		const previousStop = progressColorStops.findLast((stop) => stop.percentage <= value) ?? progressColorStops[0];
		if (previousStop === nextStop) return `hsl(${previousStop.hue} 75% 50%)`;

		const progressBetweenStops = (value - previousStop.percentage) / (nextStop.percentage - previousStop.percentage);
		const hue = previousStop.hue + (nextStop.hue - previousStop.hue) * progressBetweenStops;
		return `hsl(${hue} 75% 50%)`;
	}
</script>

<Progress.Root value={percentage} max={100} aria-label={label} aria-valuetext={valueText}>
	<div class="progress-gauge" style:--percentage-top={`${((percentageCenterY - viewBoxTop) / viewBoxHeight) * 100}%`}>
		<svg viewBox={`0 ${viewBoxTop} 200 ${viewBoxHeight}`} aria-hidden="true">
			<path class="progress-gauge-track" d={arcPath} pathLength="100" stroke-width={arcStrokeWidth} />
			{#if animatedPercentage.current > 0}
				<path
					class="progress-gauge-value"
					d={arcPath}
					pathLength="100"
					stroke-width={arcStrokeWidth}
					stroke-dasharray={`${animatedPercentage.current} 100`}
					style:stroke={progressColor}
				/>
			{/if}
		</svg>
		<span class="progress-percentage">{percentage}%</span>
	</div>
</Progress.Root>

<style lang="scss">
	.progress-gauge {
		position: relative;
		width: 100%;

		svg {
			display: block;
			width: 100%;
			overflow: visible;

			path {
				fill: none;
				stroke-linecap: round;
			}

			.progress-gauge-track {
				stroke: var(--surface);
			}
		}

		.progress-percentage {
			position: absolute;
			top: var(--percentage-top);
			left: 50%;
			transform: translate(-50%, -50%);
			font-size: clamp(2.5rem, 7vh, 4.5rem);
			font-weight: 500;
			font-variant-numeric: tabular-nums;
			line-height: 0.85;
		}
	}
</style>
