// Adapted from @shadcnuikit/ecommerce-chart1. Compare equal date ranges.
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";
import { useI18n } from "../i18n";

export default function EcommerceChart({
  chartData,
  currency,
  money,
}: {
  chartData: {
    day: string;
    current: number;
    previous: number;
    exact: bigint;
    prior: bigint;
  }[];
  currency: string;
  money: (n: bigint) => string;
}) {
  const { t } = useI18n();
  const chartConfig = {
    current: { label: t("Selected"), color: "var(--chart-1)" },
    previous: { label: t("Previous"), color: "var(--chart-2)" },
  } satisfies ChartConfig;

  return (
    <Card className="w-full min-w-0 gap-2 py-4">
      <CardHeader className="px-5">
        <CardTitle>{t("Order value over time")}</CardTitle>
        <CardDescription>
          {currency} · {t("Last {count} days", { count: chartData.length })}
        </CardDescription>
        <CardAction className="legend">
          {Object.entries(chartConfig).map(([key, config]) => (
            <span key={key}>
              <i style={{ background: config.color }} />
              {config.label}
            </span>
          ))}
        </CardAction>
      </CardHeader>
      <CardContent className="px-5">
        <ChartContainer
          className="aspect-auto h-[205px] w-full"
          config={chartConfig}
        >
          <BarChart
            accessibilityLayer
            data={chartData}
            margin={{ left: -6, right: -6, top: 12 }}
          >
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="day"
              tickLine={false}
              tickMargin={10}
              axisLine={false}
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  indicator="dashed"
                  formatter={(_, name, item) => {
                    const current = name === "current";
                    const series = current
                      ? chartConfig.current
                      : chartConfig.previous;
                    const amount = current
                      ? item.payload.exact
                      : item.payload.prior;
                    return (
                      <span>
                        {series.label} · {money(amount)}
                      </span>
                    );
                  }}
                />
              }
            />
            <Bar
              dataKey="current"
              fill="var(--color-current)"
              radius={[5, 5, 0, 0]}
              maxBarSize={25}
              isAnimationActive={false}
            />
            <Bar
              dataKey="previous"
              fill="var(--color-previous)"
              radius={[5, 5, 0, 0]}
              maxBarSize={25}
              isAnimationActive={false}
            />
          </BarChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}
