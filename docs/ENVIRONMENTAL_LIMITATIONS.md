# Environmental limitations

What QalaAir's data can and cannot support. Read this before quoting anything it shows.

## One reference monitor

Only one reference-grade PM2.5 record exists in the data held: OpenAQ location 8876. One
monitor describes the air around it. Almaty spans about 1,000 m of elevation from the northern
plain to the foothills, and winter inversions trap smoke unevenly across that slope. A
city-wide figure from one point is an approximation, and QalaAir labels it as one station.

## Low-cost sensors

The 36 low-cost units are optical counters reporting through Clarity and AirGradient. Their
readings are uncorrected:

- Optical sensors over-read in humid air, and Almaty's winter is humid when PM2.5 is highest.
- Several units failed in 2024 and 2025 and reported 1,500 to 3,000 µg/m³ for months. Those
  readings are invalid in QalaAir (see [DATA_QUALITY.md](DATA_QUALITY.md)).
- The map draws low-cost sensors with a different marker from the reference monitor and never
  blends them into one number. It draws no pollution surface between points.

## Gases

No NO₂, O₃, SO₂ or CO data for Almaty exists in the sources QalaAir can read. Traffic and
power-plant emissions therefore appear only through their particle share.

## Weather is one point, every 3 hours

Weather comes from the Almaty city weather station (WMO 36870, GHCNh KZM00036870) at 43.23 N,
76.93 E and 851 m, inside the city and 2.2 km south of the reference monitor. Being close to the
monitor helps: both sit in the same part of the slope. It is still one point. The northern plain
around the airport (681 m) and the foothills to the south have different temperature, wind and
inversion depth, and one station cannot show those differences. Precipitation is almost never
reported, so rain washout cannot be studied with this data.

## Association and cause

Cold, calm, high-pressure days have more PM2.5 in the heating season: Spearman ρ with daily
mean temperature is -0.60 (90% interval -0.66 to -0.53), with wind speed -0.25 (-0.35 to
-0.15), with humidity +0.22, with pressure +0.19. These describe co-occurrence. Cold days also
bring more coal and gas burning for heat, so weather and emissions move together and this data
cannot separate them. Published studies of Almaty attribute winter peaks to both heating
emissions and stagnant air; QalaAir's numbers agree with that picture but do not prove it.

## Gaps

The reference monitor reported 37% to 39% of hours in 2021 and 2022. Any annual mean for those
years is biased toward whichever months happened to be reported. QalaAir publishes no annual
means.

## Time

Kazakhstan moved from UTC+6 to UTC+5 on 1 March 2024. Local-day boundaries shift by one hour at
that date. Daily means before and after use the local day in force at the time.

## AQI

Categories use the U.S. EPA PM2.5 AQI (2024 breakpoints), the scale AirNow already applies to
this monitor. Kazakhstan's national limits (Order KR DSM-70) are a separate instrument and are
not shown until confirmed from the official text. WHO 2021 guideline levels appear only as
reference lines. Categories describe air, not health. QalaAir gives no medical advice.

## Forecasts

Backtests only, on one 16-month test period, for one station. Winter intervals cover 64% to
73% of outcomes against a nominal 80%. See [MODEL_CARD.md](MODEL_CARD.md).
