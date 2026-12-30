import { endOfRange } from "../../../lib/dates.js"

export const getSalesSummaryService = async (db, { from, to }) => {
  return await db.invoice.aggregate({
    _sum: {
      orderTotalAfterTax: true,
      orderTotalAmountDue: true,
      orderTotalTax: true,
      consumptionTax: true,
      orderTotalBeforeTax: true
    },
    _count: {
      id: true
    },
    where: {
      status: { not: "CANCELLED" },
      openingBalanceId: null, // los saldos iniciales son cartera, no ventas
      orderDate: {
        gte: new Date(from),
        lte: endOfRange(to)
      }
    }
  });
};

export const getSalesListService = async (db, { from, to }) => {
  return await db.invoice.findMany({
    where: {
      status: { not: "CANCELLED" },
      openingBalanceId: null, // los saldos iniciales son cartera, no ventas
      orderDate: {
        gte: new Date(from),
        lte: endOfRange(to)
      }
    },
    orderBy: {
      orderDate: "desc"
    },
    select: {
      id: true,
      orderPrefix: true,
      orderId: true,
      orderReceiverName: true,
      orderReceiverNit: true,
      orderDate: true,
      orderTotalAfterTax: true,
      orderTotalAmountDue: true,
      dianStatus: true,
      status: true
    }
  });
};

export const getSalesSummaryFormattedService = async (db, { from, to }) => {
  const result = await db.invoice.aggregate({
    _sum: {
      orderTotalAfterTax: true,
      orderTotalTax: true
    },
    _count: {
      id: true
    },
    where: {
      status: { not: "CANCELLED" },
      openingBalanceId: null, // los saldos iniciales son cartera, no ventas
      orderDate: {
        gte: new Date(from),
        lte: endOfRange(to)
      }
    }
  });

  return {
    totalInvoices: result._count.id,
    totalSales: Number(result._sum.orderTotalAfterTax || 0),
    totalTax: Number(result._sum.orderTotalTax || 0)
  };
};

const MAX_LIMIT = 1000; // seguridad servidor

export const getSalesService = async (db, {
  from,
  to,
  page = 1,
  limit = 50
}) => {

  const safeLimit = Math.min(Number(limit), MAX_LIMIT);
  const skip = (Number(page) - 1) * safeLimit;

  const where = {
    openingBalanceId: null,
    status: { not: "CANCELLED" },
    orderDate: {
      gte: new Date(from),
      lte: endOfRange(to)
    }
  };

  const [data, total] = await Promise.all([
    db.invoice.findMany({
      where,
      skip,
      take: safeLimit,
      orderBy: { orderDate: "desc" },
      select: {
        id: true,
        orderPrefix: true,
        orderId: true,
        orderReceiverName: true,
        orderReceiverNit: true,
        orderDate: true,
        orderTotalAfterTax: true,
        status: true,
        dianStatus: true
      }
    }),

    db.invoice.count({ where })
  ]);

  return {
    data,
    pagination: {
      total,
      page: Number(page),
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit)
    }
  };
};
