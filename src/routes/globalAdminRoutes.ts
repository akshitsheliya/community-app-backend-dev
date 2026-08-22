import { Router } from "express";
import {
  globalAdminLogin,
  getGlobalOverview,
  handleUserApprovalGlobal,
  copyUserToCommunity,
  moveUserCommunity,
  removeUserFromCommunity,
  getUserSessionStatus,
  acknowledgeSwitch,
  getAdminChatMessages,
  sendAdminChatMessage,
} from "../controllers/globalAdminController";

const router = Router();

router.post("/login", globalAdminLogin);
router.get("/overview", getGlobalOverview);
router.post("/approve-user", handleUserApprovalGlobal);
router.post("/copy-user", copyUserToCommunity);
router.post("/move-user", moveUserCommunity);
router.post("/remove-user", removeUserFromCommunity);

router.get("/session-status", getUserSessionStatus);
router.post("/acknowledge-switch", acknowledgeSwitch);

router.get("/chat-messages", getAdminChatMessages);
router.post("/send-chat-message", sendAdminChatMessage);

export default router;
