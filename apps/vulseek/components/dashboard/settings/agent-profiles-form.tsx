"use client";

import { BotIcon, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DialogAction } from "@/components/shared/dialog-action";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { api } from "@/utils/api";
import { HandleAgentProfile } from "./handle-agent-profile";

const PROVIDER_LABEL: Record<string, string> = {
	codex: "Codex",
	claude_code: "Claude Code",
	opencode: "OpenCode",
	pi: "Pi",
};

const HOME_LABEL: Record<string, string> = {
	codex: "codex home",
	claude_code: "claude home",
	opencode: "opencode home",
	pi: "pi home",
};

export const AgentProfilesForm = () => {
	const {
		data: agentProfiles,
		refetch,
		isLoading,
	} = api.ai.getAgentProfiles.useQuery();
	const { mutateAsync, isLoading: isRemoving } =
		api.ai.deleteAgentProfile.useMutation();

	return (
		<div className="w-full">
			<Card className="h-full bg-sidebar p-2.5 rounded-xl max-w-5xl mx-auto">
				<div className="rounded-xl bg-background shadow-md">
					<CardHeader className="flex flex-row gap-2 justify-between">
						<div>
							<CardTitle className="text-xl flex flex-row gap-2">
								<BotIcon className="size-6 text-muted-foreground self-center" />
								Agent Profiles
							</CardTitle>
							<CardDescription>
								Configure how Codex, Claude Code, OpenCode, or Pi agents
								authenticate and run inside scan sandbox containers
							</CardDescription>
						</div>
						{agentProfiles && agentProfiles.length > 0 && (
							<HandleAgentProfile />
						)}
					</CardHeader>
					<CardContent className="space-y-2 py-8 border-t">
						{isLoading ? (
							<div className="flex flex-row gap-2 items-center justify-center text-sm text-muted-foreground min-h-[25vh]">
								<span>Loading...</span>
								<Loader2 className="animate-spin size-4" />
							</div>
						) : agentProfiles?.length === 0 ? (
							<div className="flex flex-col items-center gap-3 min-h-[25vh] justify-center">
								<BotIcon className="size-8 self-center text-muted-foreground" />
								<span className="text-base text-muted-foreground text-center">
									You don't have any agent profiles
								</span>
								<HandleAgentProfile />
							</div>
						) : (
							<div className="flex flex-col gap-4 rounded-lg min-h-[25vh]">
								{agentProfiles?.map((profile) => (
									<div
										key={profile.agentProfileId}
										className="flex items-center justify-between bg-sidebar p-1 w-full rounded-lg"
									>
										<div className="flex items-center justify-between p-3.5 rounded-lg bg-background border w-full gap-4">
											<div className="min-w-0">
												<span className="text-sm font-medium">
													{profile.name}
												</span>
												<CardDescription className="break-all">
													{PROVIDER_LABEL[profile.provider] ?? profile.provider}
													{" · "}
													{profile.model}
													{" · "}
													{profile.authMode === "host_home"
														? `${HOME_LABEL[profile.provider] ?? "host home"}: ${
																profile.homePath || "env"
															}`
														: "api key"}
													{" · "}
													{profile.thinkingLevelEnabled
														? profile.thinkingLevel
														: "thinking off"}
													{" · "}
													{profile.baseUrl}
												</CardDescription>
											</div>
											<div className="flex justify-between items-center shrink-0">
												<HandleAgentProfile duplicateProfile={profile} />
												<HandleAgentProfile
													agentProfileId={profile.agentProfileId}
												/>
												<DialogAction
													title="Delete Agent Profile"
													description="Are you sure you want to delete this agent profile?"
													type="destructive"
													onClick={async () => {
														await mutateAsync({
															agentProfileId: profile.agentProfileId,
														})
															.then(() => {
																toast.success(
																	"Agent profile deleted successfully",
																);
																refetch();
															})
															.catch(() => {
																toast.error("Error deleting agent profile");
															});
													}}
												>
													<Button
														variant="ghost"
														size="icon"
														className="group hover:bg-red-500/10"
														isLoading={isRemoving}
													>
														<Trash2 className="size-4 text-primary group-hover:text-red-500" />
													</Button>
												</DialogAction>
											</div>
										</div>
									</div>
								))}
							</div>
						)}
					</CardContent>
				</div>
			</Card>
		</div>
	);
};
