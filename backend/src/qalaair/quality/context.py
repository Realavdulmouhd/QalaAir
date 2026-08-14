"""Quality rules that need more than one reading.

A low-cost sensor that starts reporting impossible values (above `PHYSICAL_MAX`) rarely fails
cleanly. In the Almaty network the faulty units drift up over weeks, then sit on a plateau near
1,500 to 3,000 ug/m3, and the hours between the impossible ones are not trustworthy either.
So once at least 10% of a sensor's readings on a UTC day are impossible, its other readings that
day become invalid too, with the reason `fault_day`. Marking them merely suspect would leave them
in charts and network medians, where a failing unit would read as pollution. Raw values are kept.
"""

from sqlalchemy import text
from sqlalchemy.orm import Session

FAULT_REASON = "fault_day"
# Share of a sensor's readings on one UTC day that must be above the physical ceiling.
FAULT_DAY_SHARE = 0.10

_CLEAR = text(
    """
    update measurement set quality_flag = 'valid', quality_reasons = '{}'
    where quality_reasons = array[:reason]::varchar[]
    """
)

_APPLY = text(
    """
    with days as (
        select sensor_id, date_trunc('day', measured_at, 'UTC') as day
        from measurement
        group by 1, 2
        having avg(case when 'above_physical_max' = any(quality_reasons) then 1.0 else 0.0 end) >= :share
    )
    update measurement m set quality_flag = 'invalid', quality_reasons = array[:reason]::varchar[]
    from days d
    where m.sensor_id = d.sensor_id
      and m.measured_at >= d.day and m.measured_at < d.day + interval '1 day'
      and m.quality_flag = 'valid'
    """
)


def flag_fault_days(s: Session) -> int:
    """Re-derive fault-day flags from scratch. Idempotent. Returns readings flagged."""
    s.execute(_CLEAR, {"reason": FAULT_REASON})
    n = s.execute(_APPLY, {"reason": FAULT_REASON, "share": FAULT_DAY_SHARE}).rowcount
    s.commit()
    return n
