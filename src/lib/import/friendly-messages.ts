/** Translates technical import validation and duplicate-match messages into plain language for UI display. */
export function friendlyValidationMessage(message: string): string {
  const quoted = message.match(/"([^"]+)"/)?.[1];

  if (message.startsWith("Missing social identifier:")) {
    return "Missing required field: Social Profile / Handle. Map or fill an Instagram, YouTube, or social link column to continue.";
  }
  if (message.startsWith("Influencer name is required")) {
    return "Missing required field: Name. Map or fill the creator's Name column to continue.";
  }
  if (message.startsWith("Invalid numeric count")) {
    return `Followers / Metric: ${quoted ? `"${quoted}"` : "This value"} isn't a valid number. Enter a whole number or shorthand like 10K or 1.5L.`;
  }
  if (message.startsWith("Count must be a non-negative number")) {
    return `Followers / Metric: ${quoted ? `"${quoted}"` : "This value"} can't be negative. Enter 0 or a positive number.`;
  }
  if (message.startsWith("Invalid price")) {
    return `Price / Rate: ${quoted ? `"${quoted}"` : "This value"} isn't a valid amount. Enter a number like ₹15,000 or 15K, or leave it blank.`;
  }
  if (message.startsWith("Engagement rate must be between 0% and 100%")) {
    return `Engagement Rate: ${quoted ? `"${quoted}"` : "This value"} isn't a valid percentage. Enter a number from 0 to 100 or leave it blank.`;
  }
  if (message.startsWith("Invalid email format")) {
    return `Email: ${quoted ? `"${quoted}"` : "This value"} isn't a valid email address. Fix it or leave it blank.`;
  }
  if (message.includes("scientific notation")) {
    return `Phone Number: ${quoted ? `"${quoted}"` : "This value"} looks cut off by spreadsheet formatting — re-enter the full number.`;
  }
  if (message.startsWith("Invalid phone number")) {
    return `Phone Number: ${quoted ? `"${quoted}"` : "This value"} isn't a valid phone number. Include a 10-digit number or country code, or leave it blank.`;
  }
  if (message.startsWith("Invalid yes/no value")) {
    return `Enter Yes or No here${quoted ? ` (got "${quoted}")` : ""}.`;
  }
  if (message.startsWith("Unsupported gender value")) {
    return `Unrecognized gender value${quoted ? ` ("${quoted}")` : ""} — try Male, Female, Non-binary, or leave blank.`;
  }
  if (message.startsWith("Skipped unrecognized sample post link")) {
    return `Unusual sample post link${quoted ? ` ("${quoted}")` : ""} — it couldn't be recognized and was skipped.`;
  }
  if (message.startsWith("Skipped unrecognized social profile")) {
    return `Unusual social link${quoted ? ` ("${quoted}")` : ""} — it couldn't be recognized and was skipped.`;
  }
  if (message.includes("Post, reel, or story URLs cannot be used as a profile")) {
    return "That's a post or reel link rather than a profile link — add it under sample posts or enter their @username.";
  }
  if (message.startsWith("Invalid Instagram username")) {
    return `Check this Instagram username${quoted ? ` ("${quoted}")` : ""} — remove spaces or unsupported characters.`;
  }
  if (message.startsWith("Invalid Instagram URL") || message.startsWith("URL is not an Instagram profile") || message.startsWith("Instagram URL is missing")) {
    return "Check this Instagram link — paste the creator's profile URL or @username.";
  }
  if (message.startsWith("Invalid YouTube") || message.startsWith("Not a YouTube") || message.startsWith("Video or Shorts") || message.startsWith("YouTube URL")) {
    return "Check this YouTube link — paste the creator's channel URL rather than a single video link.";
  }
  if (message.startsWith("Invalid Facebook") || message.startsWith("Not a Facebook") || message.startsWith("Post/reel") || message.startsWith("Facebook URL")) {
    return "Check this Facebook link — paste the creator's profile or page URL.";
  }
  if (message.startsWith("No social handle or URL provided")) {
    return "No social link or @username was found — saved for review so you can add it later.";
  }
  if (message.startsWith("Name was blank — defaulted to Instagram handle")) {
    return "Creator name was blank, so we used their Instagram @username for now.";
  }
  if (message.startsWith("Name was blank — defaulted to YouTube handle")) {
    return "Creator name was blank, so we used their YouTube handle for now.";
  }
  if (message.startsWith("Name was blank — defaulted from Reel/Post link")) {
    return "Creator name was blank, so we labeled it from the post link — update their name & @username later.";
  }
  if (message.includes("saved under sample posts — add @username later")) {
    return "Saved the post link as a sample post — add their @username later to link it to a profile.";
  }
  if (message === "Matched an existing influencer by account or media link.") {
    return "Already in Thunder — will be linked to this campaign.";
  }
  if (message === "Matched an existing influencer through a linked row in the file.") {
    return "Already in Thunder — will be linked to this campaign.";
  }
  if (message.startsWith("Shares an account or media link with row ")) {
    return message.replace("Shares an account or media link with row ", "Matches the same creator as row ");
  }
  if (message.startsWith("These grouped rows match different existing influencers")) {
    return "This row and a linked row match two different existing creators — check the handles or links.";
  }

  const emailDbMatch = message.match(/^Shares email \(([^)]+)\) with "([^"]+)"/);
  if (emailDbMatch) {
    return `Matches existing creator "${emailDbMatch[2]}" by email (${emailDbMatch[1]}) — will be skipped automatically.`;
  }
  const phoneDbMatch = message.match(/^Shares phone \(([^)]+)\) with "([^"]+)"/);
  if (phoneDbMatch) {
    return `Matches existing creator "${phoneDbMatch[2]}" by phone (${phoneDbMatch[1]}) — will be skipped automatically.`;
  }
  const emailFileMatch = message.match(/^Shares email \(([^)]+)\) with row (\d+) in file$/);
  if (emailFileMatch) {
    return `Same email (${emailFileMatch[1]}) as row ${emailFileMatch[2]} in this file — will be skipped automatically.`;
  }
  const phoneFileMatch = message.match(/^Shares phone \(([^)]+)\) with row (\d+) in file$/);
  if (phoneFileMatch) {
    return `Same phone (${phoneFileMatch[1]}) as row ${phoneFileMatch[2]} in this file — will be skipped automatically.`;
  }

  const exactLocMatch = message.match(/^Matching name & location \("([^"]+)", ([^)]+)\)(?: — @(\S+))?$/);
  if (exactLocMatch) {
    const [, creatorName, city, igHandle] = exactLocMatch;
    const igSuffix = igHandle && igHandle !== "no-ig" ? ` (@${igHandle})` : "";
    return `Matches existing creator "${creatorName}" in ${city}${igSuffix} — will be skipped automatically.`;
  }
  const exactNameMatch = message.match(/^Exact name match with existing influencer "([^"]+)"(?: \(@([^)]+)\))?$/);
  if (exactNameMatch) {
    const [, creatorName, igHandle] = exactNameMatch;
    const igSuffix = igHandle && igHandle !== "no-ig" ? ` (@${igHandle})` : "";
    return `Matches existing creator "${creatorName}"${igSuffix} — will be skipped automatically.`;
  }
  const simLocMatch = message.match(/^Similar name & matching location \("([^"]+)", ([^)]+)\)(?: — @(\S+))?$/);
  if (simLocMatch) {
    const [, creatorName, city, igHandle] = simLocMatch;
    const igSuffix = igHandle && igHandle !== "no-ig" ? ` (@${igHandle})` : "";
    return `Looks like existing creator "${creatorName}" in ${city}${igSuffix} — will be skipped automatically.`;
  }
  const simNameMatch = message.match(/^Similar name to existing influencer "([^"]+)"(?: \(@([^)]+)\))?$/);
  if (simNameMatch) {
    const [, creatorName, igHandle] = simNameMatch;
    const igSuffix = igHandle && igHandle !== "no-ig" ? ` (@${igHandle})` : "";
    return `Looks like existing creator "${creatorName}"${igSuffix} — will be skipped automatically.`;
  }
  const sameNameCityMatch = message.match(/^Same name & city \(([^)]+)\) as row (\d+) in file$/);
  if (sameNameCityMatch) {
    return `Same creator name & city (${sameNameCityMatch[1]}) as row ${sameNameCityMatch[2]} in this file — will be skipped automatically.`;
  }
  const sameNameFileMatch = message.match(/^Same name as row (\d+) in file$/);
  if (sameNameFileMatch) {
    return `Same creator name as row ${sameNameFileMatch[1]} in this file — will be skipped automatically.`;
  }

  const extractedHandleMatch = message.match(/^Extracted (@\S+) from Instagram (\S+) link\.$/);
  if (extractedHandleMatch) {
    return `Found Instagram username ${extractedHandleMatch[1]} from the ${extractedHandleMatch[2]} link.`;
  }
  const igMismatchLinkMatch = message.match(/^Instagram username \((@\S+)\) differs from (\S+) link \((@\S+)\)\.$/);
  if (igMismatchLinkMatch) {
    return `The Instagram username (${igMismatchLinkMatch[1]}) doesn't match the ${igMismatchLinkMatch[2]} link (${igMismatchLinkMatch[3]}) — double-check which one is right.`;
  }
  const igMismatchUrlMatch = message.match(/^Instagram username \((@\S+)\) differs from profile URL \((@\S+)\); using profile URL\.$/);
  if (igMismatchUrlMatch) {
    return `The Instagram username (${igMismatchUrlMatch[1]}) doesn't match the profile link (${igMismatchUrlMatch[2]}), so we used the profile link.`;
  }

  if (message.startsWith("Missing TikTok handle")) {
    return `Check this TikTok link${quoted ? ` ("${quoted}")` : ""} — include the creator's @username.`;
  }
  if (message.startsWith("Missing X handle")) {
    return `Check this X/Twitter link${quoted ? ` ("${quoted}")` : ""} — include the creator's @username.`;
  }
  if (message.startsWith("Missing LinkedIn profile")) {
    return `Check this LinkedIn link${quoted ? ` ("${quoted}")` : ""} — paste the creator's profile URL.`;
  }
  if (message.startsWith("Missing Threads handle")) {
    return `Check this Threads link${quoted ? ` ("${quoted}")` : ""} — include the creator's @username.`;
  }
  if (message.startsWith("Invalid social profile") || message.startsWith("Empty social profile")) {
    return `Check this social link${quoted ? ` ("${quoted}")` : ""} — paste a full profile URL.`;
  }

  const dupPostRowMatch = message.match(/^This Reel\/Post URL also appears in row (\d+)\.$/);
  if (dupPostRowMatch) {
    return `This sample post link also appears on row ${dupPostRowMatch[1]} in this file.`;
  }
  const dupPostDbMatch = message.match(/^This Reel\/Post URL is already linked to (.+)\.$/);
  if (dupPostDbMatch) {
    return `This sample post link is already saved under ${dupPostDbMatch[1]} in Thunder.`;
  }

  return quoted
    ? `Needs a quick check ("${quoted}") — review this creator's details before importing.`
    : "Needs a quick check — review this creator's details before importing.";
}
