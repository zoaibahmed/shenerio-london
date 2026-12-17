import { useId } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { adminMoney, adminMonthDay as dayLabel } from '@/components/admin/admin-format';
import type { DashboardPoint } from './AdminCommerceDashboard';

export default function DashboardTrend({ data, currency, metric }: { data: DashboardPoint[]; currency: string; metric: 'net' | 'orders' }) {
  const gradient = useId();
  const sales = metric === 'net';
  const format = (value: number) => sales ? adminMoney(value, currency) : value.toLocaleString('en-GB');
  return <div className="premium-chart" aria-hidden="true">
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <AreaChart data={data} margin={{ top: 10, left: 0, right: 13, bottom: 2 }} accessibilityLayer={false}>
        <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#955875" stopOpacity={0.25} /><stop offset="100%" stopColor="#955875" stopOpacity={0.02} />
        </linearGradient></defs>
        <CartesianGrid vertical={false} stroke="#e9dde6" strokeDasharray="4 4" />
        <XAxis dataKey="date" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: '#625765' }} minTickGap={25} axisLine={false} tickLine={false} />
        <YAxis width={sales ? 75 : 35} tickFormatter={format} tick={{ fontSize: 11, fill: '#625765' }} allowDecimals={false} axisLine={false} tickLine={false} />
        <Tooltip cursor={{ stroke: '#a87791' }} labelFormatter={dayLabel} formatter={(value: number) => [format(value), sales ? 'Net sales' : 'Orders']}
          contentStyle={{ borderRadius: 10, borderColor: '#eadde4', color: '#302330', boxShadow: '0 6px 22px #41223a17' }} />
        <Area type="linear" dataKey={metric} stroke="#704461" strokeWidth={2.3} fill={'url(#' + gradient + ')'}
          isAnimationActive={false} activeDot={{ r: 5, stroke: '#fff', strokeWidth: 2 }} />
      </AreaChart>
    </ResponsiveContainer>
  </div>;
}
