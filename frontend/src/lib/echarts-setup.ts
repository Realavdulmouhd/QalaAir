/* Only the ECharts parts the site draws with, so the chart chunk stays small. Loaded on demand by
   the Chart component, never in the first page load. */
import { BarChart, BoxplotChart, HeatmapChart, LineChart, ScatterChart } from "echarts/charts";
import {
  AriaComponent,
  CalendarComponent,
  GridComponent,
  MarkLineComponent,
  PolarComponent,
  TooltipComponent,
} from "echarts/components";
import { init, use as register } from "echarts/core";
import { SVGRenderer } from "echarts/renderers";

register([
  LineChart,
  BarChart,
  HeatmapChart,
  BoxplotChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
  CalendarComponent,
  PolarComponent,
  AriaComponent,
  SVGRenderer,
]);

export { init };
