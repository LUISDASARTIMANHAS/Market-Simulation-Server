// gerencia a compra e venda de ativos
import { Router } from "express";
import { marketSimulator } from "../services/marketSimulator.js";
import {
	accountOrderLimit,
	orderLimit,
	requireApiAccount,
} from "./routeMiddleware.js";
import { logger } from "../utils/logger.js";
import { httpBadRequest, httpError, httpInternalServerError } from "../utils/httpErrors.js";

const router = Router();

const createOrderHandler = (side) => async (req, res) => {
	const input = req.body;
	if (
		!input ||
		typeof input !== "object" ||
		Array.isArray(input) ||
		(side === "BUY" && !("amount" in input)) ||
		(side === "SELL" && !("amount" in input) && !("positionId" in input))
	) {
		return httpBadRequest(res, "Parâmetros inválidos para a ordem.", { input });
	}

	try {
		const result = await marketSimulator.placeOrder(
			req.marketAccountId,
			side === "BUY"
				? { side, quoteAmount: input.amount, assetId: input.assetId, clientOrderId: input.clientOrderId }
				: {
						side,
						positionId: input.positionId,
						assetAmount: input.amount,
						assetId: input.assetId,
						clientOrderId: input.clientOrderId,
					},
		);
		return res.status(201).json({ success: true, data: result });
	} catch (error) {
		const statusCode = error.statusCode || 500;
		if (statusCode >= 500) {
			logger.error("order.execution_failed", {
				accountId: req.marketAccountId,
				message: error.message,
			});
		} else {
			logger.warn("order.rejected", {
				accountId: req.marketAccountId,
				statusCode,
				message: error.message,
			});
		}
		if (statusCode >= 500) {
			return httpInternalServerError(res, error, "Não foi possível executar a ordem.");
		}
		return httpError(res, statusCode, error.message);
	}
};

router.post(
	"/buy",
	requireApiAccount,
	orderLimit,
	accountOrderLimit,
	createOrderHandler("BUY"),
);

router.post(
	"/sell",
	requireApiAccount,
	orderLimit,
	accountOrderLimit,
	createOrderHandler("SELL"),
);

export default router;
