package controlplane

import (
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// CronSchedule represents a deterministic 5-field standard crontab expression:
// minute (0-59) hour (0-23) day-of-month (1-31) month (1-12) day-of-week (0-6, 0=Sunday; 7 accepted as Sunday).
type CronSchedule struct {
	Raw         string
	minutes     uint64 // bits 0..59
	hours       uint32 // bits 0..23
	daysOfMonth uint32 // bits 1..31
	months      uint16 // bits 1..12
	daysOfWeek  uint8  // bits 0..6
	domWildcard bool
	dowWildcard bool
}

var ErrInvalidCron = errors.New("invalid cron expression")

func ParseCron(expr string) (CronSchedule, error) {
	trimmed := strings.TrimSpace(expr)
	if trimmed == "" || strings.Contains(trimmed, "?") {
		return CronSchedule{}, fmt.Errorf("%w: unsupported or empty expression", ErrInvalidCron)
	}
	fields := strings.Fields(trimmed)
	if len(fields) != 5 {
		return CronSchedule{}, fmt.Errorf("%w: expected exactly 5 fields", ErrInvalidCron)
	}
	mins, _, err := parseCronField(fields[0], 0, 59, false)
	if err != nil {
		return CronSchedule{}, fmt.Errorf("%w: minute: %v", ErrInvalidCron, err)
	}
	hrs, _, err := parseCronField(fields[1], 0, 23, false)
	if err != nil {
		return CronSchedule{}, fmt.Errorf("%w: hour: %v", ErrInvalidCron, err)
	}
	dom, domWild, err := parseCronField(fields[2], 1, 31, false)
	if err != nil {
		return CronSchedule{}, fmt.Errorf("%w: day-of-month: %v", ErrInvalidCron, err)
	}
	mon, _, err := parseCronField(fields[3], 1, 12, false)
	if err != nil {
		return CronSchedule{}, fmt.Errorf("%w: month: %v", ErrInvalidCron, err)
	}
	dow, dowWild, err := parseCronField(fields[4], 0, 7, true)
	if err != nil {
		return CronSchedule{}, fmt.Errorf("%w: day-of-week: %v", ErrInvalidCron, err)
	}
	return CronSchedule{
		Raw:         strings.Join(fields, " "),
		minutes:     mins,
		hours:       uint32(hrs),
		daysOfMonth: uint32(dom),
		months:      uint16(mon),
		daysOfWeek:  uint8(dow),
		domWildcard: domWild,
		dowWildcard: dowWild,
	}, nil
}

func parseCronField(field string, minVal, maxVal int, wrapSunday bool) (uint64, bool, error) {
	if field == "" {
		return 0, false, errors.New("empty field")
	}
	wildcard := field == "*"
	var mask uint64
	for _, part := range strings.Split(field, ",") {
		if part == "" {
			return 0, false, errors.New("empty list item")
		}
		step := 1
		rangePart := part
		if strings.Contains(part, "/") {
			pieces := strings.Split(part, "/")
			if len(pieces) != 2 || pieces[0] == "" || pieces[1] == "" {
				return 0, false, errors.New("malformed step")
			}
			s, err := strconv.Atoi(pieces[1])
			if err != nil || s <= 0 {
				return 0, false, errors.New("invalid step value")
			}
			step = s
			rangePart = pieces[0]
		}
		var start, end int
		if rangePart == "*" {
			start = minVal
			if wrapSunday {
				end = 6
			} else {
				end = maxVal
			}
		} else if strings.Contains(rangePart, "-") {
			bounds := strings.Split(rangePart, "-")
			if len(bounds) != 2 || bounds[0] == "" || bounds[1] == "" {
				return 0, false, errors.New("malformed range")
			}
			a, err1 := strconv.Atoi(bounds[0])
			b, err2 := strconv.Atoi(bounds[1])
			if err1 != nil || err2 != nil || a < minVal || b > maxVal || a > b {
				return 0, false, errors.New("range out of bounds")
			}
			start, end = a, b
		} else {
			v, err := strconv.Atoi(rangePart)
			if err != nil || v < minVal || v > maxVal {
				return 0, false, errors.New("value out of bounds")
			}
			start = v
			if strings.Contains(part, "/") {
				if wrapSunday {
					end = 6
				} else {
					end = maxVal
				}
			} else {
				end = v
			}
		}
		for v := start; v <= end; v += step {
			bit := v
			if wrapSunday && bit == 7 {
				bit = 0
			}
			if bit < 0 || bit > 63 {
				return 0, false, errors.New("bit out of range")
			}
			mask |= 1 << uint(bit)
		}
	}
	if mask == 0 {
		return 0, false, errors.New("no values matched")
	}
	return mask, wildcard, nil
}

func (c CronSchedule) matchDay(t time.Time) bool {
	domMatch := (c.daysOfMonth & (1 << uint(t.Day()))) != 0
	dowMatch := (c.daysOfWeek & (1 << uint(t.Weekday()))) != 0
	if c.domWildcard && c.dowWildcard {
		return true
	}
	if c.domWildcard {
		return dowMatch
	}
	if c.dowWildcard {
		return domMatch
	}
	return domMatch || dowMatch
}

// Next returns the earliest time strictly after `after` matching the schedule in `loc`.
// Returns zero time if no match exists within 4 years (e.g. Feb 31).
func (c CronSchedule) Next(after time.Time, loc *time.Location) time.Time {
	if loc == nil {
		loc = time.UTC
	}
	// Advance to the start of the next whole minute in loc.
	t := after.In(loc).Truncate(time.Minute).Add(time.Minute)
	limit := t.AddDate(4, 0, 0)

	for !t.After(limit) {
		if (c.months & (1 << uint(t.Month()))) == 0 {
			t = time.Date(t.Year(), t.Month()+1, 1, 0, 0, 0, 0, loc)
			continue
		}
		if !c.matchDay(t) {
			t = time.Date(t.Year(), t.Month(), t.Day()+1, 0, 0, 0, 0, loc)
			continue
		}
		if (c.hours & (1 << uint(t.Hour()))) == 0 {
			nextHour := t.Hour() + 1
			if nextHour >= 24 {
				t = time.Date(t.Year(), t.Month(), t.Day()+1, 0, 0, 0, 0, loc)
			} else {
				t = time.Date(t.Year(), t.Month(), t.Day(), nextHour, 0, 0, 0, loc)
			}
			continue
		}
		if (c.minutes & (1 << uint(t.Minute()))) == 0 {
			t = t.Add(time.Minute)
			continue
		}
		return t
	}
	return time.Time{}
}

// Upcoming returns up to `count` scheduled fire times strictly after `after`.
func (c CronSchedule) Upcoming(after time.Time, loc *time.Location, count int) []time.Time {
	if count <= 0 {
		return nil
	}
	out := make([]time.Time, 0, count)
	cursor := after
	for len(out) < count {
		next := c.Next(cursor, loc)
		if next.IsZero() {
			break
		}
		out = append(out, next)
		cursor = next
	}
	return out
}

// ValidateMinInterval checks that no two consecutive occurrences in a sample window
// (up to 64 consecutive runs) are closer than minGap (e.g. 15 minutes).
func (c CronSchedule) ValidateMinInterval(after time.Time, loc *time.Location, minGap time.Duration) error {
	runs := c.Upcoming(after, loc, 64)
	if len(runs) == 0 {
		return fmt.Errorf("%w: schedule never fires within 4 years", ErrInvalidCron)
	}
	for i := 1; i < len(runs); i++ {
		if runs[i].Sub(runs[i-1]) < minGap {
			return fmt.Errorf("%w: consecutive runs must be at least %d minutes apart", ErrInvalidCron, int(minGap.Minutes()))
		}
	}
	return nil
}
