const test = require('node:test')
const assert = require('node:assert/strict')

const {
  haversineMeters,
  computeLateMinutes,
  computeLeaveDays,
  listDateRange,
  computePayrollLine,
  HrService,
} = require('../dist/modules/hr/hr.service')

test('Phase 9: haversineMeters, computeLateMinutes, computeLeaveDays & listDateRange', () => {
  assert.equal(haversineMeters(25.2048, 55.2708, 25.2048, 55.2708), 0)
  const d = haversineMeters(25.2048, 55.2708, 25.2148, 55.2708)
  assert.ok(d > 1000 && d < 1200, `Expected ~1112m, got ${d}`)

  const onTime = new Date(2026, 11, 1, 9, 10, 0)
  assert.equal(computeLateMinutes(onTime, '09:00', 15), 0)
  const late = new Date(2026, 11, 1, 9, 45, 0)
  assert.equal(computeLateMinutes(late, '09:00', 15), 30)

  assert.equal(computeLeaveDays('2026-12-05', '2026-12-07'), 3)
  assert.deepEqual(listDateRange('2026-12-05', '2026-12-07'), ['2026-12-05', '2026-12-06', '2026-12-07'])
  assert.throws(() => computeLeaveDays('2026-12-10', '2026-12-05'), /before start date/)
  assert.throws(() => computeLeaveDays('2026-01-01', '2026-05-01'), /cannot exceed 60 days/)
})

test('Phase 9: computePayrollLine calculates daily rate, unpaid leave & late deductions accurately', () => {
  const line = computePayrollLine({
    baseSalary: 5200,
    workingDays: 26,
    presentDays: 24,
    lateDays: 3, // 0.5 day deduction = 100
    paidLeaveDays: 1,
    unpaidLeaveDays: 1, // 1 day deduction = 200
  })
  assert.equal(line.dailyRate, 200)
  assert.equal(line.unpaidDeduction, 200)
  assert.equal(line.lateDeduction, 100)
  assert.equal(line.totalDeductions, 300)
  assert.equal(line.netPayable, 4900)
})

test('Phase 9: HrService blocks double check-in, check-out before check-in & excess leave quota', async () => {
  let todayAtt = null
  const prisma = {
    employeeProfile: {
      findUnique: async () => ({
        orgId: 'o1', userId: 'u1', shiftStart: '09:00', shiftEnd: '18:00', graceMinutes: 15,
        annualLeaveQuota: 2, sickLeaveQuota: 5, casualLeaveQuota: 3,
        officeLat: 25.2048, officeLng: 55.2708, geofenceMeters: 500,
      }),
    },
    attendanceRecord: {
      findUnique: async () => todayAtt,
      upsert: async ({ create }) => { todayAtt = { id: 'a1', ...create }; return todayAtt },
      update: async ({ data }) => { todayAtt = { ...todayAtt, ...data }; return todayAtt },
    },
    leaveRequest: {
      findMany: async () => [{ type: 'ANNUAL', days: 1 }],
    },
  }
  const notifications = { create: async () => {} }
  const service = new HrService(prisma, notifications)

  // Check-out before check-in fails
  await assert.rejects(() => service.checkOut('o1', 'u1', {}), /check in before checking out/)

  // Check-in outside geofence marks isFieldVisit=true
  const ci = await service.checkIn('o1', 'u1', { lat: 25.2500, lng: 55.3000, note: 'Client yard' })
  assert.equal(ci.isFieldVisit, true)
  assert.ok(ci.checkInDistanceM > 500)

  // Double check-in rejected
  await assert.rejects(() => service.checkIn('o1', 'u1', {}), /already checked in/)

  // Check-out succeeds, then double check-out fails
  const co = await service.checkOut('o1', 'u1', { note: 'Done' })
  assert.ok(co.checkOutAt)
  await assert.rejects(() => service.checkOut('o1', 'u1', {}), /already checked out/)

  // Excess leave quota rejected (only 1 day remaining of 2)
  await assert.rejects(
    () => service.createLeave('o1', 'u1', { type: 'ANNUAL', startDate: '2026-12-10', endDate: '2026-12-12' }),
    /Insufficient annual leave balance/,
  )
})
