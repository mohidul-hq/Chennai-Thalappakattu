const fs = require('fs');
const path = require('path');

const rawData = `
NON-VEG STARTERS
Chicken Manchurian — 200
Chilli Chicken — 240
Ginger Chicken — 280
Salt & Pepper Chicken — 280
Chicken Burbura — 280
Lemon Chicken — 280
Chicken Drumstick Lollipop — 250
Chicken Lollipop — 250
Dragon Chicken — 280
Crispy Chicken — 290
Chicken Fry — 200
Chicken 65 — 230

CHICKEN GRAVY
Chicken Masala — 250
Kadai Chicken — 250
Chicken Do Pyaza — 270
Butter Chicken — 300
Chicken Kolapuri — 290
Punjabi Chicken — 300
Mughlai Chicken — 300
Hyderabadi Chicken — 290
Chicken Bhuna — 290
Chicken Kassa — 300
Chicken Keema — 300
Chicken Korma — 300
Shifa Hotel Special Gravy — 450

NON-VEG RICE
Chicken Fried Rice — 160
Chicken Schezwan Fried Rice — 200
Egg Fried Rice — 150

BIRYANI
Egg Biryani — 150
Hyderabadi Dum Biryani — 150
Fry Piece Biryani — 170
Mughlai Biryani — 200
Lollipop Biryani — 200
Spicy Dum Biryani — 250
Prawn Biryani — 350
Fish Biryani — 300
Chicken Tikka Biryani — 300
Tandoor Chicken Biryani — 350

NON-VEG ROLL & NOODLES
Normal Shawarma — 120
Special Shawarma — 150
Shawarma Plate — 180
Egg Noodles — 130
Chicken Noodles — 150
Schezwan Noodles — 180

TANDOOR SNACKS
Chicken Tikka — 150
Tandoor Chicken — 300
Reshmi Kebab — 150
Alfam — 350

EGG
Boiled Egg — 20
Omelette — 30
Egg Bhurji — 70
Egg Masala — 150
Egg Keema Masala — 200
Egg 65 — 250
Egg Chilly — 250

VEG STARTERS
Paneer Manchurian — 200
Paneer Chilly — 200
Paneer 65 — 200
Paneer Mega Stick — 250
Gobi 65 — 200
Gobi Chilly — 200
Gobi Manchurian — 200
Baby Corn Chilly — 230
Baby Corn 65 — 230
Baby Corn Manchurian — 230
Mushroom 65 — 230
Mushroom Chilly — 230
Crispy Chilly Baby Corn — 240

ROTI & PARATHA
Romali Roti — 40
Butter Roti — 40
Tandoor Roti — 30
Plain Naan — 50
Butter Naan — 60
Garlic Naan — 80
Plain Kulcha — 60
Laccha Paratha — 40

NOODLES
Veg Noodles — 120
Veg Schezwan Noodles — 150
Mushroom Noodles — 190
Gobi Noodles — 190
Paneer Noodles — 180

VEG GRAVY
Dal Fry — 170
Dal Tadka — 190
Butter Dal — 200
Veg Kadai — 200
Veg Kolhapuri — 220
Mix Veg — 220
Kadai Paneer — 230
Mutter Paneer — 230
Paneer Masala — 230
Paneer Butter Masla — 250
Malai Kofta — 300
Kaju Masala — 330
Kaju Paneer Masala — 350
Shahi Paneer — 350
Paneer Moriom — 370
Mushroom Masala — 230

RICE
Lemon Rice — 140
Jeera Rice — 140
Veg Fried Rice — 140
Baby Corn Fried Rice — 190
Gobi Fried Rice — 190
Veg Schezwan Fried Rice — 180
Mushroom Fried Rice — 200
Paneer Fried Rice — 200
Veg Biryani — 150
Ghee Rice — 140
`;

const lines = rawData.split('\n').map(l => l.trim()).filter(l => l.length > 0);

const db = {
  categories: [],
  items: [],
  settings: {
    restaurantName: "SHIFA HOTEL",
    address: "Opp. Mahindra Showroom, Bathu Basti, Garacharma, Sri Vijaya Puram, South Andaman",
    phone: "+91 9933205840",
    showDietary: true,
    acceptOrders: false
  }
};

let currentCategory = null;
let catId = 1;
let itemId = 1;

const images = {
  biryani: "https://images.unsplash.com/photo-1631515243349-e0cb75fb8d3a?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400",
  gravy: "https://images.unsplash.com/photo-1627366422957-3efa9c6df0fc?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400",
  bread: "https://images.unsplash.com/photo-1788601988466-9f361c34c6cb?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400",
  noodles: "https://images.unsplash.com/photo-1617093727343-374698b1b08d?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400",
  starter: "https://images.unsplash.com/photo-1626074353765-517a681e40be?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400",
  vegGravy: "https://images.unsplash.com/photo-1565557623262-b51c2513a641?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400",
  egg: "https://images.unsplash.com/photo-1588165171080-c89acfa5ee83?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400",
  rice: "https://images.unsplash.com/photo-1552611052-33e04de081de?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=400"
};

const getDescAndImg = (name, catName) => {
  let img = images.starter;
  let desc = "Deliciously prepared with authentic spices and fresh ingredients.";
  let dietary = "Non-Veg";

  if (catName.includes("VEG") && !catName.includes("NON-VEG")) dietary = "Veg";
  if (catName.includes("ROTI") || catName.includes("PARATHA")) dietary = "Veg";

  if (name.toLowerCase().includes("paneer") || name.toLowerCase().includes("mushroom") || name.toLowerCase().includes("gobi") || name.toLowerCase().includes("veg") || name.toLowerCase().includes("dal")) {
    dietary = "Veg";
  }

  if (catName.includes("BIRYANI") || name.toLowerCase().includes("biryani")) {
    img = images.biryani;
    desc = "Aromatic basmati rice cooked with rich spices and herbs.";
  } else if (catName.includes("GRAVY") || name.toLowerCase().includes("masala")) {
    img = dietary === "Veg" ? images.vegGravy : images.gravy;
    desc = "Rich, flavorful curry cooked slowly to perfection.";
  } else if (catName.includes("NOODLES") || name.toLowerCase().includes("noodles")) {
    img = images.noodles;
    desc = "Wok-tossed noodles with fresh veggies and savory sauces.";
  } else if (catName.includes("ROTI") || catName.includes("PARATHA") || catName.includes("NAAN")) {
    img = images.bread;
    desc = "Freshly baked Indian bread, perfect for pairing with curries.";
  } else if (catName.includes("EGG")) {
    img = images.egg;
    desc = "A wholesome and spicy egg delight.";
  } else if (catName.includes("RICE")) {
    img = images.rice;
    desc = "Flavorful rice dish tossed with spices and fresh ingredients.";
  } else if (name.toLowerCase().includes("shawarma")) {
    img = images.starter;
    desc = "Juicy and tender meat wrapped with fresh sauces.";
  }

  return { img, desc, dietary };
};

for (const line of lines) {
  if (!line.includes('—')) {
    // It's a category
    currentCategory = { id: catId++, name: line, status: 'Active' };
    db.categories.push(currentCategory);
  } else {
    // It's an item
    const parts = line.split('—');
    const name = parts[0].trim().replace(/₹/g, '').trim();
    const priceStr = parts[1].trim().replace(/₹/g, '').trim();
    // if price is like 150/300, just take the first for simplicity
    const price = parseInt(priceStr.split('/')[0]);

    const { img, desc, dietary } = getDescAndImg(name, currentCategory.name);

    db.items.push({
      id: itemId++,
      name: name,
      categoryId: currentCategory.id,
      price: price,
      dietary: dietary,
      status: "Available",
      image: img,
      description: desc
    });
  }
}

fs.writeFileSync(path.join(__dirname, 'data.json'), JSON.stringify(db, null, 2));
console.log('Database updated with ' + db.items.length + ' items.');
